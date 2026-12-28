// 61-Bone Production VRM 1.0 Humanoid Skeleton + Canonical T-Pose + Part-Aware Smooth Geodesic Skinning
// Includes: Core (hips..head, jaw), Eyes (leftEye, rightEye), Clavicles, Arms, 30 Articulated Finger Bones,
// Legs + Toes, and 6 Secondary Hair Spring Bones. Every bone is connected, named to VRM 1.0 spec, and
// mathematically bound with exact inverseBindMatrices in canonical T-pose.

import * as THREE from 'three';
import type { CharacterProportions, MeshPartData, PartRegion, VolumetricCharacterModel } from './volumetricMesh';
import type { MaterialBundle } from './materialEngine';
import { buildFacialMorphTargets, type FacialMorphMap } from './facialEngine';

export type HumanoidBoneName =
  // Core (7)
  | 'hips'
  | 'spine'
  | 'chest'
  | 'upperChest'
  | 'neck'
  | 'head'
  | 'jaw'
  // Eyes (2)
  | 'leftEye'
  | 'rightEye'
  // Left Arm (4)
  | 'leftShoulder'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  // Left Fingers (15)
  | 'leftThumbMetacarpal'
  | 'leftThumbProximal'
  | 'leftThumbDistal'
  | 'leftIndexProximal'
  | 'leftIndexIntermediate'
  | 'leftIndexDistal'
  | 'leftMiddleProximal'
  | 'leftMiddleIntermediate'
  | 'leftMiddleDistal'
  | 'leftRingProximal'
  | 'leftRingIntermediate'
  | 'leftRingDistal'
  | 'leftLittleProximal'
  | 'leftLittleIntermediate'
  | 'leftLittleDistal'
  // Right Arm (4)
  | 'rightShoulder'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  // Right Fingers (15)
  | 'rightThumbMetacarpal'
  | 'rightThumbProximal'
  | 'rightThumbDistal'
  | 'rightIndexProximal'
  | 'rightIndexIntermediate'
  | 'rightIndexDistal'
  | 'rightMiddleProximal'
  | 'rightMiddleIntermediate'
  | 'rightMiddleDistal'
  | 'rightRingProximal'
  | 'rightRingIntermediate'
  | 'rightRingDistal'
  | 'rightLittleProximal'
  | 'rightLittleIntermediate'
  | 'rightLittleDistal'
  // Legs + Toes (8)
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'leftToes'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot'
  | 'rightToes'
  // Secondary Hair Spring Bones (6)
  | 'hairBack1'
  | 'hairBack2'
  | 'hairLeft1'
  | 'hairLeft2'
  | 'hairRight1'
  | 'hairRight2';

export interface BoneDef {
  name: HumanoidBoneName;
  parent: HumanoidBoneName | null;
  vrmHumanoid: boolean; // true = standard VRMC_vrm 1.0 humanoid bone
  springChain?: 'hairBack' | 'hairLeft' | 'hairRight';
}

export const HUMANOID_BONE_DEFS: BoneDef[] = [
  { name: 'hips', parent: null, vrmHumanoid: true },
  { name: 'spine', parent: 'hips', vrmHumanoid: true },
  { name: 'chest', parent: 'spine', vrmHumanoid: true },
  { name: 'upperChest', parent: 'chest', vrmHumanoid: true },
  { name: 'neck', parent: 'upperChest', vrmHumanoid: true },
  { name: 'head', parent: 'neck', vrmHumanoid: true },
  { name: 'jaw', parent: 'head', vrmHumanoid: true },
  { name: 'leftEye', parent: 'head', vrmHumanoid: true },
  { name: 'rightEye', parent: 'head', vrmHumanoid: true },

  // Left Arm & Hand (+X side)
  { name: 'leftShoulder', parent: 'upperChest', vrmHumanoid: true },
  { name: 'leftUpperArm', parent: 'leftShoulder', vrmHumanoid: true },
  { name: 'leftLowerArm', parent: 'leftUpperArm', vrmHumanoid: true },
  { name: 'leftHand', parent: 'leftLowerArm', vrmHumanoid: true },
  { name: 'leftThumbMetacarpal', parent: 'leftHand', vrmHumanoid: true },
  { name: 'leftThumbProximal', parent: 'leftThumbMetacarpal', vrmHumanoid: true },
  { name: 'leftThumbDistal', parent: 'leftThumbProximal', vrmHumanoid: true },
  { name: 'leftIndexProximal', parent: 'leftHand', vrmHumanoid: true },
  { name: 'leftIndexIntermediate', parent: 'leftIndexProximal', vrmHumanoid: true },
  { name: 'leftIndexDistal', parent: 'leftIndexIntermediate', vrmHumanoid: true },
  { name: 'leftMiddleProximal', parent: 'leftHand', vrmHumanoid: true },
  { name: 'leftMiddleIntermediate', parent: 'leftMiddleProximal', vrmHumanoid: true },
  { name: 'leftMiddleDistal', parent: 'leftMiddleIntermediate', vrmHumanoid: true },
  { name: 'leftRingProximal', parent: 'leftHand', vrmHumanoid: true },
  { name: 'leftRingIntermediate', parent: 'leftRingProximal', vrmHumanoid: true },
  { name: 'leftRingDistal', parent: 'leftRingIntermediate', vrmHumanoid: true },
  { name: 'leftLittleProximal', parent: 'leftHand', vrmHumanoid: true },
  { name: 'leftLittleIntermediate', parent: 'leftLittleProximal', vrmHumanoid: true },
  { name: 'leftLittleDistal', parent: 'leftLittleIntermediate', vrmHumanoid: true },

  // Right Arm & Hand (-X side)
  { name: 'rightShoulder', parent: 'upperChest', vrmHumanoid: true },
  { name: 'rightUpperArm', parent: 'rightShoulder', vrmHumanoid: true },
  { name: 'rightLowerArm', parent: 'rightUpperArm', vrmHumanoid: true },
  { name: 'rightHand', parent: 'rightLowerArm', vrmHumanoid: true },
  { name: 'rightThumbMetacarpal', parent: 'rightHand', vrmHumanoid: true },
  { name: 'rightThumbProximal', parent: 'rightThumbMetacarpal', vrmHumanoid: true },
  { name: 'rightThumbDistal', parent: 'rightThumbProximal', vrmHumanoid: true },
  { name: 'rightIndexProximal', parent: 'rightHand', vrmHumanoid: true },
  { name: 'rightIndexIntermediate', parent: 'rightIndexProximal', vrmHumanoid: true },
  { name: 'rightIndexDistal', parent: 'rightIndexIntermediate', vrmHumanoid: true },
  { name: 'rightMiddleProximal', parent: 'rightHand', vrmHumanoid: true },
  { name: 'rightMiddleIntermediate', parent: 'rightMiddleProximal', vrmHumanoid: true },
  { name: 'rightMiddleDistal', parent: 'rightMiddleIntermediate', vrmHumanoid: true },
  { name: 'rightRingProximal', parent: 'rightHand', vrmHumanoid: true },
  { name: 'rightRingIntermediate', parent: 'rightRingProximal', vrmHumanoid: true },
  { name: 'rightRingDistal', parent: 'rightRingIntermediate', vrmHumanoid: true },
  { name: 'rightLittleProximal', parent: 'rightHand', vrmHumanoid: true },
  { name: 'rightLittleIntermediate', parent: 'rightLittleProximal', vrmHumanoid: true },
  { name: 'rightLittleDistal', parent: 'rightLittleIntermediate', vrmHumanoid: true },

  // Legs + Toes
  { name: 'leftUpperLeg', parent: 'hips', vrmHumanoid: true },
  { name: 'leftLowerLeg', parent: 'leftUpperLeg', vrmHumanoid: true },
  { name: 'leftFoot', parent: 'leftLowerLeg', vrmHumanoid: true },
  { name: 'leftToes', parent: 'leftFoot', vrmHumanoid: true },

  { name: 'rightUpperLeg', parent: 'hips', vrmHumanoid: true },
  { name: 'rightLowerLeg', parent: 'rightUpperLeg', vrmHumanoid: true },
  { name: 'rightFoot', parent: 'rightLowerLeg', vrmHumanoid: true },
  { name: 'rightToes', parent: 'rightFoot', vrmHumanoid: true },

  // Secondary Hair Spring Chains
  { name: 'hairBack1', parent: 'head', vrmHumanoid: false, springChain: 'hairBack' },
  { name: 'hairBack2', parent: 'hairBack1', vrmHumanoid: false, springChain: 'hairBack' },
  { name: 'hairLeft1', parent: 'head', vrmHumanoid: false, springChain: 'hairLeft' },
  { name: 'hairLeft2', parent: 'hairLeft1', vrmHumanoid: false, springChain: 'hairLeft' },
  { name: 'hairRight1', parent: 'head', vrmHumanoid: false, springChain: 'hairRight' },
  { name: 'hairRight2', parent: 'hairRight1', vrmHumanoid: false, springChain: 'hairRight' },
];

export interface ProductionRiggedCharacter {
  rootGroup: THREE.Group;
  skinnedMeshes: THREE.SkinnedMesh[];
  headMesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  rootBone: THREE.Bone;
  bonesMap: Record<HumanoidBoneName, THREE.Bone>;
  restLocalPositions: Record<HumanoidBoneName, THREE.Vector3>;
  restLocalQuaternions: Record<HumanoidBoneName, THREE.Quaternion>;
  worldRestPositions: Record<HumanoidBoneName, THREE.Vector3>;
  proportions: CharacterProportions;
  materials: MaterialBundle;
  facialMorphs: FacialMorphMap;
  dispose: () => void;
}

/** Computes exact canonical T-pose world coordinates for all 61 bones from measured character proportions */
export function computeCanonicalBoneWorldPositions(
  p: CharacterProportions
): Record<HumanoidBoneName, THREE.Vector3> {
  const pos = {} as Record<HumanoidBoneName, THREE.Vector3>;
  const armY = p.shoulderY - 0.025;

  // Core
  pos.hips = new THREE.Vector3(0, p.hipY, 0);
  pos.spine = new THREE.Vector3(0, p.hipY * 0.45 + p.waistY * 0.55, 0);
  pos.chest = new THREE.Vector3(0, p.waistY * 0.3 + p.chestY * 0.7, 0);
  pos.upperChest = new THREE.Vector3(0, p.chestY * 0.35 + p.shoulderY * 0.65, 0);
  pos.neck = new THREE.Vector3(0, p.neckY, 0);
  pos.head = new THREE.Vector3(0, p.chinY + p.headRy * 0.25, 0);
  pos.jaw = new THREE.Vector3(0, p.chinY + p.headRy * 0.22, p.headRz * 0.22);

  // Eyes
  pos.leftEye = new THREE.Vector3(p.eyeOffsetX, p.eyeY, p.eyeZ);
  pos.rightEye = new THREE.Vector3(-p.eyeOffsetX, p.eyeY, p.eyeZ);

  // Arms & 10 Fingers (Canonical T-pose along ±X)
  const buildArmSide = (side: 1 | -1) => {
    const pre = side === 1 ? 'left' : 'right';
    const shX = side * (p.chestRx * 0.52);
    const upArmX = side * p.shoulderHalfW;
    const elbowX = side * (p.shoulderHalfW + p.armLength * 0.5);
    const wristX = side * (p.shoulderHalfW + p.armLength);
    const palmLen = p.handLen * 0.48;
    const palmEndX = wristX + side * palmLen;

    pos[`${pre}Shoulder` as HumanoidBoneName] = new THREE.Vector3(shX, p.shoulderY - 0.01, 0);
    pos[`${pre}UpperArm` as HumanoidBoneName] = new THREE.Vector3(upArmX, armY, 0);
    pos[`${pre}LowerArm` as HumanoidBoneName] = new THREE.Vector3(elbowX, armY, 0);
    pos[`${pre}Hand` as HumanoidBoneName] = new THREE.Vector3(wristX, armY, 0);

    // Thumb
    const thumbLen = p.handLen * 0.38;
    pos[`${pre}ThumbMetacarpal` as HumanoidBoneName] = new THREE.Vector3(
      wristX + side * palmLen * 0.35,
      armY - 0.004,
      p.wristR * 0.95
    );
    pos[`${pre}ThumbProximal` as HumanoidBoneName] = new THREE.Vector3(
      wristX + side * (palmLen * 0.45 + thumbLen * 0.35),
      armY - 0.008,
      p.wristR * 1.1 + thumbLen * 0.25
    );
    pos[`${pre}ThumbDistal` as HumanoidBoneName] = new THREE.Vector3(
      wristX + side * (palmLen * 0.45 + thumbLen * 0.65),
      armY - 0.012,
      p.wristR * 1.1 + thumbLen * 0.48
    );

    const fingerConfigs = [
      { key: 'Index', z: 0.025, len: p.handLen * 0.47 },
      { key: 'Middle', z: 0.008, len: p.handLen * 0.52 },
      { key: 'Ring', z: -0.009, len: p.handLen * 0.47 },
      { key: 'Little', z: -0.024, len: p.handLen * 0.38 },
    ];
    for (const fc of fingerConfigs) {
      pos[`${pre}${fc.key}Proximal` as HumanoidBoneName] = new THREE.Vector3(palmEndX, armY, fc.z);
      pos[`${pre}${fc.key}Intermediate` as HumanoidBoneName] = new THREE.Vector3(
        palmEndX + side * fc.len * 0.36,
        armY - 0.001,
        fc.z
      );
      pos[`${pre}${fc.key}Distal` as HumanoidBoneName] = new THREE.Vector3(
        palmEndX + side * fc.len * 0.7,
        armY - 0.002,
        fc.z
      );
    }
  };
  buildArmSide(1);
  buildArmSide(-1);

  // Legs + Toes
  pos.leftUpperLeg = new THREE.Vector3(p.legHipOffsetX, p.crotchY + 0.015, 0);
  pos.leftLowerLeg = new THREE.Vector3(p.legHipOffsetX, p.kneeY, 0);
  pos.leftFoot = new THREE.Vector3(p.legHipOffsetX, p.ankleY, 0);
  pos.leftToes = new THREE.Vector3(p.legHipOffsetX, 0.025, p.footLen * 0.48);

  pos.rightUpperLeg = new THREE.Vector3(-p.legHipOffsetX, p.crotchY + 0.015, 0);
  pos.rightLowerLeg = new THREE.Vector3(-p.legHipOffsetX, p.kneeY, 0);
  pos.rightFoot = new THREE.Vector3(-p.legHipOffsetX, p.ankleY, 0);
  pos.rightToes = new THREE.Vector3(-p.legHipOffsetX, 0.025, p.footLen * 0.48);

  // Secondary Hair Spring Bones
  pos.hairBack1 = new THREE.Vector3(0, p.headCenterY, -p.headRz * 1.05);
  pos.hairBack2 = new THREE.Vector3(0, p.shoulderY - 0.04, -p.headRz * 1.2);
  pos.hairLeft1 = new THREE.Vector3(p.headRx * 1.0, p.headCenterY, p.headRz * 0.08);
  pos.hairLeft2 = new THREE.Vector3(p.headRx * 1.04, p.chinY - 0.04, p.headRz * 0.04);
  pos.hairRight1 = new THREE.Vector3(-p.headRx * 1.0, p.headCenterY, p.headRz * 0.08);
  pos.hairRight2 = new THREE.Vector3(-p.headRx * 1.04, p.chinY - 0.04, p.headRz * 0.04);

  return pos;
}

function pointToSegDistSq(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-7) return p.distanceToSquared(a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq));
  const cx = a.x + t * abx;
  const cy = a.y + t * aby;
  const cz = a.z + t * abz;
  return (p.x - cx) ** 2 + (p.y - cy) ** 2 + (p.z - cz) ** 2;
}

/** Computes clean, L1-normalized, part-aware smooth skinning weights for a single anatomical sub-mesh */
function computePartSkinWeights(
  part: MeshPartData,
  boneIndexMap: Map<HumanoidBoneName, number>,
  worldPos: Record<HumanoidBoneName, THREE.Vector3>,
  segA: THREE.Vector3[],
  segB: THREE.Vector3[],
  p: CharacterProportions
) {
  const geo = part.geometry;
  const posAttr = geo.attributes.position;
  const vCount = posAttr.count;
  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);

  const idxOf = (name: HumanoidBoneName) => boneIndexMap.get(name)!;
  const setSingle = (i: number, bIdx: number) => {
    skinIndices[i * 4] = bIdx;
    skinWeights[i * 4] = 1;
  };

  // Dedicated rigid bindings for Eyes (100% bound to leftEye / rightEye for crisp gaze!)
  if (part.region === 'leftEye' || part.region === 'rightEye') {
    const bIdx = idxOf(part.region === 'leftEye' ? 'leftEye' : 'rightEye');
    for (let i = 0; i < vCount; i++) setSingle(i, bIdx);
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    return;
  }

  const v = new THREE.Vector3();
  const scoreCandidates = (i: number, candidates: HumanoidBoneName[], sigma: number) => {
    v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const scored: { idx: number; w: number }[] = [];
    for (const name of candidates) {
      const bIdx = idxOf(name);
      const d2 = pointToSegDistSq(v, segA[bIdx], segB[bIdx]);
      const w = Math.exp(-d2 / (2 * sigma * sigma)) + 1e-7 / (d2 + 1e-5);
      scored.push({ idx: bIdx, w });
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
  };

  const leftFingerBones: HumanoidBoneName[] = [
    'leftHand',
    'leftThumbMetacarpal',
    'leftThumbProximal',
    'leftThumbDistal',
    'leftIndexProximal',
    'leftIndexIntermediate',
    'leftIndexDistal',
    'leftMiddleProximal',
    'leftMiddleIntermediate',
    'leftMiddleDistal',
    'leftRingProximal',
    'leftRingIntermediate',
    'leftRingDistal',
    'leftLittleProximal',
    'leftLittleIntermediate',
    'leftLittleDistal',
  ];
  const rightFingerBones: HumanoidBoneName[] = [
    'rightHand',
    'rightThumbMetacarpal',
    'rightThumbProximal',
    'rightThumbDistal',
    'rightIndexProximal',
    'rightIndexIntermediate',
    'rightIndexDistal',
    'rightMiddleProximal',
    'rightMiddleIntermediate',
    'rightMiddleDistal',
    'rightRingProximal',
    'rightRingIntermediate',
    'rightRingDistal',
    'rightLittleProximal',
    'rightLittleIntermediate',
    'rightLittleDistal',
  ];

  const region: PartRegion = part.region;
  const wristAbsX = p.shoulderHalfW + p.armLength;

  for (let i = 0; i < vCount; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);

    if (region === 'face') {
      // Lower front chin/jaw responds subtly to jaw bone; rest of head to head + neck blend
      if (py < p.chinY + p.headRy * 0.42 && pz > 0) {
        scoreCandidates(i, ['head', 'jaw'], 0.048);
      } else {
        scoreCandidates(i, ['head', 'neck'], 0.065);
      }
    } else if (region === 'hair') {
      // Back & side hair locks respond cleanly to hair spring bones, crown stays anchored to head
      if (pz < -p.headRz * 0.78 && py < p.headCenterY + p.headRy * 0.35) {
        scoreCandidates(i, ['head', 'hairBack1', 'hairBack2'], 0.075);
      } else if (px > p.headRx * 0.78 && py < p.headCenterY + p.headRy * 0.45) {
        scoreCandidates(i, ['head', 'hairLeft1', 'hairLeft2'], 0.055);
      } else if (px < -p.headRx * 0.78 && py < p.headCenterY + p.headRy * 0.45) {
        scoreCandidates(i, ['head', 'hairRight1', 'hairRight2'], 0.055);
      } else {
        setSingle(i, idxOf('head'));
      }
    } else if (region === 'skin') {
      // Neck + Left/Right Hands & 10 Fingers
      if (Math.abs(px) < p.chestRx * 0.6) {
        scoreCandidates(i, ['upperChest', 'neck', 'head'], 0.055);
      } else if (px > 0) {
        if (px > wristAbsX + 0.025) {
          scoreCandidates(i, leftFingerBones, 0.015);
        } else {
          scoreCandidates(i, ['leftLowerArm', 'leftHand'], 0.032);
        }
      } else {
        if (px < -wristAbsX - 0.025) {
          scoreCandidates(i, rightFingerBones, 0.015);
        } else {
          scoreCandidates(i, ['rightLowerArm', 'rightHand'], 0.032);
        }
      }
    } else if (region === 'upperClothing') {
      if (px > p.chestRx * 0.85) {
        scoreCandidates(i, ['upperChest', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand'], 0.065);
      } else if (px < -p.chestRx * 0.85) {
        scoreCandidates(i, ['upperChest', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand'], 0.065);
      } else {
        scoreCandidates(i, ['hips', 'spine', 'chest', 'upperChest', 'leftShoulder', 'rightShoulder'], 0.09);
      }
    } else if (region === 'lowerClothing') {
      if (px >= 0) {
        scoreCandidates(i, ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot'], 0.075);
      } else {
        scoreCandidates(i, ['hips', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'], 0.075);
      }
    } else if (region === 'shoes') {
      if (px >= 0) {
        scoreCandidates(i, ['leftLowerLeg', 'leftFoot', 'leftToes'], 0.055);
      } else {
        scoreCandidates(i, ['rightLowerLeg', 'rightFoot', 'rightToes'], 0.055);
      }
    } else {
      setSingle(i, idxOf('hips'));
    }
  }

  // Silence unused worldPos lint if needed
  void worldPos;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/** Assembles the complete 61-bone canonical T-pose ProductionRiggedCharacter with morph targets & materials */
export function buildProductionRiggedCharacter(
  model: VolumetricCharacterModel,
  materials: MaterialBundle
): ProductionRiggedCharacter {
  const p = model.proportions;
  const worldRestPositions = computeCanonicalBoneWorldPositions(p);

  const bones: THREE.Bone[] = [];
  const bonesMap = {} as Record<HumanoidBoneName, THREE.Bone>;
  const boneIndexMap = new Map<HumanoidBoneName, number>();
  const restLocalPositions = {} as Record<HumanoidBoneName, THREE.Vector3>;
  const restLocalQuaternions = {} as Record<HumanoidBoneName, THREE.Quaternion>;

  HUMANOID_BONE_DEFS.forEach((def, idx) => {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bones.push(bone);
    bonesMap[def.name] = bone;
    boneIndexMap.set(def.name, idx);
  });

  for (const def of HUMANOID_BONE_DEFS) {
    const bone = bonesMap[def.name];
    if (def.parent) {
      bonesMap[def.parent].add(bone);
      bone.position.copy(worldRestPositions[def.name]).sub(worldRestPositions[def.parent]);
    } else {
      bone.position.copy(worldRestPositions[def.name]);
    }
    bone.quaternion.identity();
    restLocalPositions[def.name] = bone.position.clone();
    restLocalQuaternions[def.name] = bone.quaternion.clone();
  }

  // Precompute bone segment endpoints for distance-based skinning
  const firstChild = new Map<HumanoidBoneName, HumanoidBoneName>();
  for (const def of HUMANOID_BONE_DEFS) {
    if (def.parent && !firstChild.has(def.parent)) firstChild.set(def.parent, def.name);
  }
  const segA: THREE.Vector3[] = [];
  const segB: THREE.Vector3[] = [];
  for (const def of HUMANOID_BONE_DEFS) {
    const a = worldRestPositions[def.name];
    const child = firstChild.get(def.name);
    let b: THREE.Vector3;
    if (child) {
      b = worldRestPositions[child];
    } else if (def.name.includes('Distal')) {
      const par = worldRestPositions[def.parent!];
      b = a.clone().add(a.clone().sub(par).normalize().multiplyScalar(0.022));
    } else if (def.name.includes('Toes')) {
      b = a.clone().add(new THREE.Vector3(0, 0, 0.04));
    } else if (def.name === 'hairBack2' || def.name === 'hairLeft2' || def.name === 'hairRight2') {
      b = a.clone().add(new THREE.Vector3(0, -0.07, 0));
    } else if (def.name === 'jaw') {
      b = a.clone().add(new THREE.Vector3(0, -0.04, 0.05));
    } else {
      b = a.clone().add(new THREE.Vector3(0, 0.05, 0));
    }
    segA.push(a);
    segB.push(b);
  }

  const rootGroup = new THREE.Group();
  rootGroup.name = 'CharForgeCharacter';

  const rootBone = bonesMap.hips;
  rootGroup.add(rootBone);
  rootGroup.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(bones);
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  let headMesh!: THREE.SkinnedMesh;
  let facialMorphs: FacialMorphMap = {};

  for (const part of model.parts) {
    const clonedPart: MeshPartData = { ...part, geometry: part.geometry.clone() };
    computePartSkinWeights(clonedPart, boneIndexMap, worldRestPositions, segA, segB, p);

    // Attach 14 real geometric facial morph targets directly onto Head_Face!
    if (clonedPart.region === 'face') {
      facialMorphs = buildFacialMorphTargets(clonedPart.geometry, p);
    }

    const mat = materials.materialsByRegion[clonedPart.region];
    const sm = new THREE.SkinnedMesh(clonedPart.geometry, mat);
    sm.name = clonedPart.name;
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.bind(skeleton);
    if (clonedPart.region === 'face') {
      sm.updateMorphTargets();
      headMesh = sm;
    }
    rootGroup.add(sm);
    skinnedMeshes.push(sm);
  }

  // Explicitly calculate & verify exact canonical T-pose inverseBindMatrices
  rootGroup.updateMatrixWorld(true);
  skeleton.calculateInverses();

  return {
    rootGroup,
    skinnedMeshes,
    headMesh,
    skeleton,
    rootBone,
    bonesMap,
    restLocalPositions,
    restLocalQuaternions,
    worldRestPositions,
    proportions: p,
    materials,
    facialMorphs,
    dispose: () => {
      skinnedMeshes.forEach((sm) => sm.geometry.dispose());
      materials.dispose();
    },
  };
}

/** Restores exact canonical T-pose (zero displacement, identity rotations, exact rest hip offset) */
export function restoreCanonicalTPose(rig: ProductionRiggedCharacter) {
  for (const def of HUMANOID_BONE_DEFS) {
    const bone = rig.bonesMap[def.name];
    bone.position.copy(rig.restLocalPositions[def.name]);
    bone.quaternion.copy(rig.restLocalQuaternions[def.name]);
    bone.scale.set(1, 1, 1);
  }
  if (rig.headMesh.morphTargetInfluences) {
    rig.headMesh.morphTargetInfluences.fill(0);
  }
  rig.rootGroup.updateMatrixWorld(true);
}
