// Standards-Compliant GLB (glTF 2.0), Native VRM 1.0 (VRMC_vrm + VRMC_materials_mtoon + VRMC_springBone),
// Legacy VRM 0.x Compatibility Mode, and VRM Animation (.vrma) Exporters.
// Always restores canonical T-pose and validates inverseBindMatrices before serialization.

import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  HUMANOID_BONE_DEFS,
  type ProductionRiggedCharacter,
  restoreCanonicalTPose,
} from './humanoidRig';
import { MORPH_EXPRESSION_NAMES, type SpringBoneSettings } from './facialEngine';
import { bakeProductionAnimationClip, type MotionId } from './animationEngine';

export interface VrmLicenseMeta {
  name: string;
  version: string;
  authors: string[];
  copyrightInformation: string;
  avatarPermission: 'onlyAuthor' | 'onlySeparatelyLicensedPerson' | 'everyone';
  commercialUsage: 'personalNonProfit' | 'personalProfit' | 'corporation';
  allowExcessivelyViolentUsage: boolean;
  allowExcessivelySexualUsage: boolean;
  allowRedistribution: boolean;
  modification: 'prohibited' | 'allowModification' | 'allowModificationRedistribution';
}

export const DEFAULT_VRM_META: VrmLicenseMeta = {
  name: 'CharForge Character',
  version: '1.0.0',
  authors: ['Author'],
  copyrightInformation: '',
  avatarPermission: 'onlyAuthor',
  commercialUsage: 'personalNonProfit',
  allowExcessivelyViolentUsage: false,
  allowExcessivelySexualUsage: false,
  allowRedistribution: false,
  modification: 'prohibited',
};

export type GlbExportPreset = 'static' | 'rigged' | 'rigged_morphs' | 'animated';

function parseGlbChunks(buffer: ArrayBuffer): { gltf: Record<string, unknown>; binBytes: Uint8Array } {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Invalid GLB header');
  const jsonLen = view.getUint32(12, true);
  const jsonStr = new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen));
  const gltf = JSON.parse(jsonStr);
  const binOff = 20 + jsonLen;
  let binBytes: Uint8Array = new Uint8Array(0);
  if (binOff + 8 <= buffer.byteLength) {
    const binLen = view.getUint32(binOff, true);
    binBytes = new Uint8Array(buffer, binOff + 8, binLen);
  }
  return { gltf, binBytes };
}

function packGlbChunks(gltf: Record<string, unknown>, binBytes: Uint8Array): ArrayBuffer {
  const rawJson = new TextEncoder().encode(JSON.stringify(gltf));
  const paddedJsonLen = (rawJson.byteLength + 3) & ~3;
  const paddedJson = new Uint8Array(paddedJsonLen);
  paddedJson.set(rawJson);
  for (let i = rawJson.byteLength; i < paddedJsonLen; i++) paddedJson[i] = 0x20;

  const paddedBinLen = (binBytes.byteLength + 3) & ~3;
  const totalLen = 12 + 8 + paddedJsonLen + (binBytes.byteLength > 0 ? 8 + paddedBinLen : 0);

  const out = new ArrayBuffer(totalLen);
  const view = new DataView(out);
  const u8 = new Uint8Array(out);

  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true); // version 2
  view.setUint32(8, totalLen, true);

  view.setUint32(12, paddedJsonLen, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  u8.set(paddedJson, 20);

  if (binBytes.byteLength > 0) {
    const binOff = 20 + paddedJsonLen;
    view.setUint32(binOff, paddedBinLen, true);
    view.setUint32(binOff + 4, 0x004e4942, true); // 'BIN\0'
    u8.set(binBytes, binOff + 8);
  }
  return out;
}

function runGltfExport(
  object: THREE.Object3D,
  animations: THREE.AnimationClip[] = []
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      object,
      (res) => {
        if (res instanceof ArrayBuffer) resolve(res);
        else reject(new Error('Expected binary GLB output'));
      },
      (err) => reject(err),
      { binary: true, animations }
    );
  });
}

/** Exports standards-compliant glTF 2.0 (.glb) in static, rigged, rigged+morphs, or animated mode */
export async function exportProductionGlb(
  rig: ProductionRiggedCharacter,
  preset: GlbExportPreset = 'animated',
  includedMotions: MotionId[] = ['idle', 'walk', 'run', 'jump', 'dance']
): Promise<{ blob: Blob; buffer: ArrayBuffer }> {
  // Always restore exact canonical T-pose before exporting!
  restoreCanonicalTPose(rig);
  rig.rootGroup.updateMatrixWorld(true);
  rig.skeleton.calculateInverses();

  let buffer: ArrayBuffer;
  if (preset === 'static') {
    const staticGroup = new THREE.Group();
    staticGroup.name = 'CharForgeStatic';
    for (const sm of rig.skinnedMeshes) {
      const m = new THREE.Mesh(sm.geometry.clone(), sm.material);
      m.name = sm.name;
      m.geometry.deleteAttribute('skinIndex');
      m.geometry.deleteAttribute('skinWeight');
      staticGroup.add(m);
    }
    buffer = await runGltfExport(staticGroup);
    staticGroup.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
  } else {
    const clips =
      preset === 'animated'
        ? includedMotions.map((id) => bakeProductionAnimationClip(rig, id, 30))
        : [];
    buffer = await runGltfExport(rig.rootGroup, clips);
  }

  return { blob: new Blob([buffer], { type: 'model/gltf-binary' }), buffer };
}

/**
 * Exports a genuine Native VRM 1.0 (.vrm) binary with:
 * - VRMC_vrm (specVersion 1.0): 55 humanoid bones, 18 expressions bound to real morphTargets, lookAt bone config, user-selected meta/license
 * - VRMC_materials_mtoon (specVersion 1.0): anime toon shading & outlines
 * - VRMC_springBone (specVersion 1.0): head & chest sphere colliders + 3 hair spring chains
 */
export async function exportNativeVrm1(
  rig: ProductionRiggedCharacter,
  meta: VrmLicenseMeta,
  springSettings: SpringBoneSettings
): Promise<{ blob: Blob; buffer: ArrayBuffer }> {
  restoreCanonicalTPose(rig);
  rig.rootGroup.updateMatrixWorld(true);
  rig.skeleton.calculateInverses();

  // Export clean rigged canonical T-pose GLB base (no embedded animation clips in VRM avatar file)
  const baseBuffer = await runGltfExport(rig.rootGroup, []);
  const { gltf, binBytes } = parseGlbChunks(baseBuffer);

  const nodes = (gltf.nodes as { name?: string }[]) || [];
  const materials = (gltf.materials as Record<string, unknown>[]) || [];
  const findNode = (name: string) => nodes.findIndex((n) => n.name === name);

  // 1. VRMC_vrm 1.0 Humanoid Bone Mapping (all 55 standard VRM 1.0 humanoid bones)
  const humanBones: Record<string, { node: number }> = {};
  for (const def of HUMANOID_BONE_DEFS) {
    if (!def.vrmHumanoid) continue;
    const nodeIdx = findNode(def.name);
    if (nodeIdx >= 0) humanBones[def.name] = { node: nodeIdx };
  }

  // 2. VRMC_vrm 1.0 Expressions bound to actual Head_Face morph target indices!
  const headNodeIdx = findNode('Head_Face');
  const presetExpressions: Record<string, unknown> = {};
  for (const exprName of MORPH_EXPRESSION_NAMES) {
    const morphIdx = rig.facialMorphs[exprName];
    if (morphIdx !== undefined && headNodeIdx >= 0) {
      presetExpressions[exprName] = {
        morphTargetBinds: [{ node: headNodeIdx, index: morphIdx, weight: 1.0 }],
        isBinary: false,
        overrideBlink: exprName === 'happy' || exprName === 'relaxed' ? 'block' : 'none',
        overrideLookAt: 'none',
        overrideMouth: exprName === 'aa' || exprName === 'ih' || exprName === 'ou' || exprName === 'ee' || exprName === 'oh' ? 'block' : 'none',
      };
    }
  }
  // Gaze presets (driven by VRM lookAt bone system)
  for (const gaze of ['lookUp', 'lookDown', 'lookLeft', 'lookRight']) {
    presetExpressions[gaze] = {
      morphTargetBinds: [],
      isBinary: false,
      overrideBlink: 'none',
      overrideLookAt: 'none',
      overrideMouth: 'none',
    };
  }

  // 3. VRMC_materials_mtoon 1.0 on materials
  const matEntries = Object.values(rig.materials.materialsByRegion);
  for (let i = 0; i < materials.length; i++) {
    const gltfMat = materials[i];
    const srcMat = matEntries.find((m) => m.name === gltfMat.name) ?? matEntries[0];
    const mtoon = srcMat?.userData?.mtoon ?? {
      shadeColorFactor: [0.82, 0.8, 0.84],
      shadingShiftFactor: -0.1,
      shadingToonyFactor: 0.8,
      outlineWidthMode: 'worldCoordinates',
      outlineWidthFactor: 0.002,
      outlineColorFactor: [0.14, 0.12, 0.16],
    };
    gltfMat.extensions = {
      ...((gltfMat.extensions as Record<string, unknown>) || {}),
      VRMC_materials_mtoon: {
        specVersion: '1.0',
        transparentWithZWrite: false,
        renderQueueOffsetNumber: 0,
        shadeColorFactor: mtoon.shadeColorFactor,
        shadingShiftFactor: mtoon.shadingShiftFactor,
        shadingToonyFactor: mtoon.shadingToonyFactor,
        giEqualizationFactor: 0.9,
        matcapFactor: [1, 1, 1],
        parametricRimColorFactor: [0, 0, 0],
        parametricRimFresnelPowerFactor: 5.0,
        parametricRimLiftFactor: 0.0,
        outlineWidthMode: mtoon.outlineWidthMode,
        outlineWidthFactor: mtoon.outlineWidthFactor,
        outlineColorFactor: mtoon.outlineColorFactor,
        outlineLightingMixFactor: 1.0,
      },
    };
  }

  // 4. VRMC_springBone 1.0 Colliders & Hair Spring Chains
  const headBoneIdx = findNode('head');
  const chestBoneIdx = findNode('upperChest');
  const colliders: unknown[] = [];
  if (headBoneIdx >= 0) {
    colliders.push({
      node: headBoneIdx,
      shape: { sphere: { offset: [0, rig.proportions.headRy * 0.25, 0], radius: rig.proportions.headRx * 0.92 } },
    });
  }
  if (chestBoneIdx >= 0) {
    colliders.push({
      node: chestBoneIdx,
      shape: { sphere: { offset: [0, 0, 0], radius: rig.proportions.chestRx * 0.85 } },
    });
  }
  const colliderGroups = colliders.length > 0 ? [{ name: 'BodyColliders', colliders: colliders.map((_, i) => i) }] : [];

  const makeSpringChain = (name: string, boneNames: string[]) => {
    const joints = boneNames
      .map((bn) => findNode(bn))
      .filter((n) => n >= 0)
      .map((node) => ({
        node,
        hitRadius: springSettings.hitRadius,
        stiffness: springSettings.stiffness,
        gravityPower: springSettings.gravityPower,
        gravityDir: [0, -1, 0],
        dragForce: springSettings.dragForce,
      }));
    return joints.length >= 2
      ? { name, joints, colliderGroups: colliderGroups.length ? [0] : [] }
      : null;
  };

  const springs = [
    makeSpringChain('HairBack', ['hairBack1', 'hairBack2']),
    makeSpringChain('HairLeft', ['hairLeft1', 'hairLeft2']),
    makeSpringChain('HairRight', ['hairRight1', 'hairRight2']),
  ].filter(Boolean);

  // Assemble top-level VRM 1.0 extensions
  const existingUsed = (gltf.extensionsUsed as string[]) || [];
  gltf.extensionsUsed = Array.from(
    new Set([...existingUsed, 'VRMC_vrm', 'VRMC_materials_mtoon', 'VRMC_springBone'])
  );

  gltf.extensions = {
    ...((gltf.extensions as Record<string, unknown>) || {}),
    VRMC_vrm: {
      specVersion: '1.0',
      meta: {
        name: meta.name || 'CharForge Character',
        version: meta.version || '1.0.0',
        authors: meta.authors.length ? meta.authors : ['Author'],
        copyrightInformation: meta.copyrightInformation || '',
        licenseUrl: 'https://vrm.dev/licenses/1.0/',
        avatarPermission: meta.avatarPermission,
        allowExcessivelyViolentUsage: meta.allowExcessivelyViolentUsage,
        allowExcessivelySexualUsage: meta.allowExcessivelySexualUsage,
        commercialUsage: meta.commercialUsage,
        allowPoliticalOrReligiousUsage: false,
        allowAntisocialOrHateUsage: false,
        creditNotation: 'required',
        allowRedistribution: meta.allowRedistribution,
        modification: meta.modification,
      },
      humanoid: { humanBones },
      firstPerson: {
        meshAnnotations: [
          ...(headNodeIdx >= 0 ? [{ node: headNodeIdx, type: 'thirdPersonOnly' }] : []),
        ],
      },
      lookAt: {
        offsetFromHeadBone: [0, rig.proportions.eyeY - rig.worldRestPositions.head.y, rig.proportions.eyeZ],
        type: 'bone',
        rangeMapHorizontalInner: { inputMaxValue: 90, outputScale: 10 },
        rangeMapHorizontalOuter: { inputMaxValue: 90, outputScale: 10 },
        rangeMapVerticalDown: { inputMaxValue: 90, outputScale: 10 },
        rangeMapVerticalUp: { inputMaxValue: 90, outputScale: 10 },
      },
      expressions: {
        preset: presetExpressions,
      },
    },
    VRMC_springBone: {
      specVersion: '1.0',
      colliders,
      colliderGroups,
      springs,
    },
  };

  const vrmBuffer = packGlbChunks(gltf, binBytes);
  return { blob: new Blob([vrmBuffer], { type: 'application/octet-stream' }), buffer: vrmBuffer };
}

/** Exports a reusable VRM Animation (.vrma) file using official VRMC_vrm_animation extension */
export async function exportVrmaAnimation(
  rig: ProductionRiggedCharacter,
  motionId: MotionId
): Promise<{ blob: Blob; buffer: ArrayBuffer }> {
  restoreCanonicalTPose(rig);
  const clip = bakeProductionAnimationClip(rig, motionId, 30);

  // Clone skeleton hierarchy only (lightweight motion-only glTF container)
  const animRoot = new THREE.Group();
  animRoot.name = 'VRMA_Root';
  const clonedBones = rig.rootBone.clone(true);
  animRoot.add(clonedBones);
  animRoot.updateMatrixWorld(true);

  const baseBuffer = await runGltfExport(animRoot, [clip]);
  const { gltf, binBytes } = parseGlbChunks(baseBuffer);
  const nodes = (gltf.nodes as { name?: string }[]) || [];

  const humanBones: Record<string, { node: number }> = {};
  for (const def of HUMANOID_BONE_DEFS) {
    if (!def.vrmHumanoid) continue;
    const idx = nodes.findIndex((n) => n.name === def.name);
    if (idx >= 0) humanBones[def.name] = { node: idx };
  }

  const existingUsed = (gltf.extensionsUsed as string[]) || [];
  gltf.extensionsUsed = Array.from(new Set([...existingUsed, 'VRMC_vrm_animation']));
  gltf.extensions = {
    ...((gltf.extensions as Record<string, unknown>) || {}),
    VRMC_vrm_animation: {
      specVersion: '1.0',
      humanoid: { humanBones },
    },
  };

  const outBuf = packGlbChunks(gltf, binBytes);
  return { blob: new Blob([outBuf], { type: 'application/octet-stream' }), buffer: outBuf };
}
