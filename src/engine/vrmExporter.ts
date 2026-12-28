// 0-cost glTF 2.0 (.glb) and valid VRM 0.x (.vrm) Binary Exporter
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { BONE_DEFS, type RiggedCharacter } from './autoRigger';
import { resetRigPose } from './cmuMotion';

function exportSceneToGlbBuffer(object: THREE.Object3D): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      object,
      (result) => {
        if (result instanceof ArrayBuffer) resolve(result);
        else reject(new Error('Expected binary GLB ArrayBuffer'));
      },
      (err) => reject(err),
      { binary: true }
    );
  });
}

/** Injects official VRM 0.x humanoid metadata into a binary GLB buffer to produce a valid .vrm file */
function injectVrmExtensionIntoGlb(glbBuffer: ArrayBuffer, title: string): Blob {
  const view = new DataView(glbBuffer);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('Invalid GLB header');

  const jsonChunkLen = view.getUint32(12, true);
  const jsonBytes = new Uint8Array(glbBuffer, 20, jsonChunkLen);
  const gltf = JSON.parse(new TextDecoder().decode(jsonBytes));

  // Locate optional BIN chunk
  const binHeaderOffset = 20 + jsonChunkLen;
  let binBytes: Uint8Array = new Uint8Array(0);
  if (binHeaderOffset + 8 <= glbBuffer.byteLength) {
    const binLen = view.getUint32(binHeaderOffset, true);
    binBytes = new Uint8Array(glbBuffer, binHeaderOffset + 8, binLen);
  }

  // Map glTF node indices by bone name
  const nodes: { name?: string }[] = gltf.nodes || [];
  const humanBones = BONE_DEFS.map((def) => {
    const nodeIdx = nodes.findIndex((n) => n.name === def.name);
    return {
      bone: def.name,
      node: nodeIdx >= 0 ? nodeIdx : 0,
      useDefaultValues: true,
    };
  });

  const headNodeIdx = nodes.findIndex((n) => n.name === 'head');
  const materials: { name?: string }[] = gltf.materials || [];

  gltf.extensionsUsed = Array.from(new Set([...(gltf.extensionsUsed || []), 'VRM']));
  gltf.extensions = {
    ...(gltf.extensions || {}),
    VRM: {
      exporterVersion: 'CharForgeStudio-1.0',
      specVersion: '0.0',
      meta: {
        title: title || 'CharForge Character',
        version: '1.0',
        author: 'CharForge Studio (0-Cost)',
        contactInformation: '',
        reference: '',
        allowedUserName: 'Everyone',
        violentUssageName: 'Disallow',
        sexualUssageName: 'Disallow',
        commercialUssageName: 'Allow',
        licenseName: 'CC0',
      },
      humanoid: {
        humanBones,
        armStretch: 0.05,
        legStretch: 0.05,
        upperArmTwist: 0.5,
        lowerArmTwist: 0.5,
        upperLegTwist: 0.5,
        lowerLegTwist: 0.5,
        feetSpacing: 0,
        hasTranslationDoF: false,
      },
      firstPerson: {
        firstPersonBone: headNodeIdx >= 0 ? headNodeIdx : 0,
        firstPersonBoneOffset: { x: 0, y: 0.06, z: 0 },
        meshAnnotations: [],
        lookAtTypeName: 'Bone',
      },
      blendShapeMaster: { blendShapeGroups: [] },
      secondaryAnimation: { boneGroups: [], colliderGroups: [] },
      materialProperties: materials.map((m) => ({
        name: m.name || 'CharacterMaterial',
        shader: 'VRM_USE_GLTFSHADER',
        renderQueue: 2000,
        floatProperties: {},
        vectorProperties: {},
        textureProperties: {},
        keywordMap: {},
        tagMap: {},
      })),
    },
  };

  // Re-encode JSON chunk padded with spaces (0x20) to 4-byte boundary
  const rawJson = new TextEncoder().encode(JSON.stringify(gltf));
  const paddedJsonLen = (rawJson.byteLength + 3) & ~3;
  const paddedJson = new Uint8Array(paddedJsonLen);
  paddedJson.set(rawJson);
  for (let i = rawJson.byteLength; i < paddedJsonLen; i++) paddedJson[i] = 0x20;

  const paddedBinLen = (binBytes.byteLength + 3) & ~3;
  const totalLen = 12 + 8 + paddedJsonLen + (binBytes.byteLength > 0 ? 8 + paddedBinLen : 0);

  const out = new ArrayBuffer(totalLen);
  const outView = new DataView(out);
  const outU8 = new Uint8Array(out);

  // Header
  outView.setUint32(0, 0x46546c67, true); // 'glTF'
  outView.setUint32(4, 2, true); // version 2
  outView.setUint32(8, totalLen, true);

  // JSON Chunk
  outView.setUint32(12, paddedJsonLen, true);
  outView.setUint32(16, 0x4e4f534a, true); // 'JSON'
  outU8.set(paddedJson, 20);

  // BIN Chunk
  if (binBytes.byteLength > 0) {
    const binOff = 20 + paddedJsonLen;
    outView.setUint32(binOff, paddedBinLen, true);
    outView.setUint32(binOff + 4, 0x004e4942, true); // 'BIN\0'
    outU8.set(binBytes, binOff + 8);
  }

  return new Blob([out], { type: 'application/octet-stream' });
}

export async function exportCharacterAsGlb(rig: RiggedCharacter): Promise<Blob> {
  resetRigPose(rig.bonesMap, rig.restPositions, rig.restQuaternions);
  rig.skinnedMesh.updateMatrixWorld(true);
  const buffer = await exportSceneToGlbBuffer(rig.skinnedMesh);
  return new Blob([buffer], { type: 'model/gltf-binary' });
}

export async function exportCharacterAsVrm(rig: RiggedCharacter, title: string): Promise<Blob> {
  resetRigPose(rig.bonesMap, rig.restPositions, rig.restQuaternions);
  rig.skinnedMesh.updateMatrixWorld(true);
  const buffer = await exportSceneToGlbBuffer(rig.skinnedMesh);
  return injectVrmExtensionIntoGlb(buffer, title);
}
