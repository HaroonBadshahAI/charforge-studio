import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import * as fs from 'node:fs';
import * as path from 'node:path';
// @ts-expect-error gltf-validator has no bundled types
import { validateBytes } from 'gltf-validator';
import {
  buildVolumetricCharacter,
  type CharacterProportions,
} from '../volumetricMesh';
import { buildProductionRiggedCharacter, HUMANOID_BONE_DEFS } from '../humanoidRig';
import { validateProductionCharacter } from '../modelValidator';
import {
  bakeProductionAnimationClip,
  evaluateMotionPose,
  exportProductionCmuBvh,
  parseProductionBvh,
} from '../animationEngine';
import { DEFAULT_SPRING_SETTINGS, MORPH_EXPRESSION_NAMES } from '../facialEngine';
import {
  DEFAULT_VRM_META,
  exportNativeVrm1,
  exportProductionGlb,
  exportVrmaAnimation,
} from '../exporters';
import type { MaterialBundle } from '../materialEngine';
import type { PartRegion } from '../volumetricMesh';

/** Minimal headless 2D canvas mock for Node/Vitest environment (no DOM Canvas needed for geometry/rig/export tests) */
function makeMockCanvas(w = 512, h = 768): HTMLCanvasElement {
  const data = new Uint8ClampedArray(w * h * 4);
  // Draw an opaque humanoid silhouette in the center so silhouette width measurements work identically
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    const halfW = ny < 0.17 ? w * 0.11 : ny < 0.52 ? w * 0.16 : w * 0.12;
    for (let x = 0; x < w; x++) {
      if (Math.abs(x - w * 0.5) <= halfW && ny > 0.03 && ny < 0.96) {
        const i = (y * w + x) * 4;
        data[i] = 180;
        data[i + 1] = 120;
        data[i + 2] = 90;
        data[i + 3] = 255;
      }
    }
  }
  return {
    width: w,
    height: h,
    getContext: () => ({
      getImageData: (_sx: number, sy: number, sw: number, sh: number) => {
        const out = new Uint8ClampedArray(sw * sh * 4);
        for (let r = 0; r < sh; r++) {
          const srcRow = Math.min(h - 1, sy + r);
          out.set(data.subarray(srcRow * w * 4, srcRow * w * 4 + sw * 4), r * sw * 4);
        }
        return { data: out, width: sw, height: sh };
      },
      drawImage: () => {},
      clearRect: () => {},
      fillRect: () => {},
    }),
  } as unknown as HTMLCanvasElement;
}

function makeHeadlessMaterials(): MaterialBundle {
  const mk = (name: string, roughness: number) => {
    const m = new THREE.MeshStandardMaterial({ name, roughness, metalness: 0.02, color: 0xdddddd });
    m.userData.mtoon = {
      shadeColorFactor: [0.82, 0.8, 0.84],
      shadingShiftFactor: -0.1,
      shadingToonyFactor: 0.85,
      outlineWidthMode: 'worldCoordinates',
      outlineWidthFactor: 0.002,
      outlineColorFactor: [0.14, 0.12, 0.16],
    };
    return m;
  };
  const materialsByRegion: Record<PartRegion, THREE.MeshStandardMaterial> = {
    face: mk('M_Head_Face', 0.68),
    leftEye: mk('M_Eye_Left', 0.12),
    rightEye: mk('M_Eye_Right', 0.12),
    hair: mk('M_Hair', 0.48),
    upperClothing: mk('M_Upper_Clothing', 0.86),
    lowerClothing: mk('M_Lower_Clothing', 0.88),
    shoes: mk('M_Shoes', 0.52),
    skin: mk('M_Skin_Hands', 0.62),
  };
  return {
    albedoCanvas: makeMockCanvas(1024, 1024),
    normalCanvas: makeMockCanvas(512, 512),
    roughnessCanvas: makeMockCanvas(512, 512),
    aoCanvas: makeMockCanvas(512, 512),
    albedoTex: new THREE.Texture() as unknown as THREE.CanvasTexture,
    normalTex: new THREE.Texture() as unknown as THREE.CanvasTexture,
    roughnessTex: new THREE.Texture() as unknown as THREE.CanvasTexture,
    aoTex: new THREE.Texture() as unknown as THREE.CanvasTexture,
    materialsByRegion,
    resolution: 2048,
    shadingMode: 'mtoon',
    dispose: () => Object.values(materialsByRegion).forEach((m) => m.dispose()),
  };
}

describe('CharForge Studio Production 3D Engine', () => {
  it('generates true volumetric manifold 3D character with 0 non-manifold edges & >=15% depth ratio', () => {
    const front = makeMockCanvas(512, 768);
    const left = makeMockCanvas(384, 768);
    const model = buildVolumetricCharacter(front, null, {
      preset: 'standard',
      leftCanvas: left,
      hasBackView: true,
    });

    expect(model.parts.length).toBe(8);
    expect(model.audit.triangleCount).toBeGreaterThanOrEqual(18000);
    expect(model.audit.nonManifoldEdges).toBe(0);
    expect(model.audit.degenerateTriangles).toBe(0);
    expect(model.audit.invalidNormals).toBe(0);
    // Baseline IMG_5340 had 9.3% depth-to-height ratio; upgraded volumetric mesh must be >= 15%!
    expect(model.audit.boundingBox.depthToHeightRatio).toBeGreaterThanOrEqual(15);
    const p: CharacterProportions = model.proportions;
    expect(p.usedSideViews).toBe(true);
  });

  it('builds 61-bone VRM 1.0 humanoid rig with 100% normalized weights, exact bind matrices & 14 active facial morphs', () => {
    const model = buildVolumetricCharacter(makeMockCanvas(), null, { preset: 'lightweight', hasBackView: true });
    const rig = buildProductionRiggedCharacter(model, makeHeadlessMaterials());
    const report = validateProductionCharacter(rig);

    expect(report.productionReady).toBe(true);
    expect(report.failCount).toBe(0);
    expect(report.boneCount).toBe(HUMANOID_BONE_DEFS.length);
    expect(report.boneCount).toBe(61);
    expect(report.humanoidBoneCount).toBe(55);
    expect(report.unweightedVertices).toBe(0);
    expect(report.invalidJointIndices).toBe(0);
    expect(report.maxWeightNormError).toBeLessThan(1e-4);
    expect(report.maxBindMatrixError).toBeLessThan(1e-4);
    expect(report.morphTargetCount).toBe(MORPH_EXPRESSION_NAMES.length);
  });

  it('animates fingers, bakes THREE.AnimationClip, and round-trips CMU BVH cleanly', () => {
    const model = buildVolumetricCharacter(makeMockCanvas(), null, { preset: 'lightweight' });
    const rig = buildProductionRiggedCharacter(model, makeHeadlessMaterials());

    const pointPose = evaluateMotionPose('point', 0.5);
    expect(pointPose.rotations.rightIndexProximal).toBeDefined();
    expect(pointPose.rotations.rightMiddleProximal).toBeDefined();

    const clip = bakeProductionAnimationClip(rig, 'walk', 30);
    expect(clip.tracks.length).toBeGreaterThan(10);
    expect(clip.duration).toBeGreaterThan(0.5);

    const bvhText = exportProductionCmuBvh(rig, 'walk', 30);
    const parsed = parseProductionBvh(bvhText, 'walk.bvh');
    expect(parsed.frameCount).toBeGreaterThan(30);
    expect(parsed.joints.some((j) => j.target === 'leftUpperArm')).toBe(true);
  });

  it('exports Khronos-valid GLB (with animations), distinct Native VRM 1.0, and VRMA', async () => {
    // Provide minimal FileReader shim for Three.js GLTFExporter in Node
    if (typeof globalThis.FileReader === 'undefined') {
      class NodeFileReader {
        result: ArrayBuffer | null = null;
        onloadend: (() => void) | null = null;
        readAsArrayBuffer(blob: Blob) {
          blob.arrayBuffer().then((ab) => {
            this.result = ab;
            this.onloadend?.();
          });
        }
      }
      (globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;
    }

    const model = buildVolumetricCharacter(makeMockCanvas(), null, { preset: 'lightweight', hasBackView: true });
    const rig = buildProductionRiggedCharacter(model, makeHeadlessMaterials());

    const glb = await exportProductionGlb(rig, 'animated', ['idle', 'walk', 'dance']);
    const vrm = await exportNativeVrm1(
      rig,
      { ...DEFAULT_VRM_META, name: 'CharForge Upgraded Sample', authors: ['Haroon'] },
      DEFAULT_SPRING_SETTINGS
    );
    const vrma = await exportVrmaAnimation(rig, 'walk');

    // Verify GLB and VRM are genuinely distinct binary assets (not identical!)
    expect(glb.buffer.byteLength).toBeGreaterThan(50_000);
    expect(vrm.buffer.byteLength).toBeGreaterThan(50_000);
    expect(glb.buffer.byteLength).not.toBe(vrm.buffer.byteLength);

    // Validate exported animated GLB with official Khronos gltf-validator!
    const glbReport = await validateBytes(new Uint8Array(glb.buffer));
    expect(glbReport.issues.numErrors).toBe(0);

    // Validate exported Native VRM 1.0 JSON structure
    const vrmView = new DataView(vrm.buffer);
    const jsonLen = vrmView.getUint32(12, true);
    const vrmJson = JSON.parse(new TextDecoder().decode(new Uint8Array(vrm.buffer, 20, jsonLen)));
    expect(vrmJson.extensionsUsed).toContain('VRMC_vrm');
    expect(vrmJson.extensionsUsed).toContain('VRMC_materials_mtoon');
    expect(vrmJson.extensionsUsed).toContain('VRMC_springBone');
    expect(vrmJson.extensions.VRMC_vrm.specVersion).toBe('1.0');
    expect(Object.keys(vrmJson.extensions.VRMC_vrm.humanoid.humanBones).length).toBe(55);
    expect(Object.keys(vrmJson.extensions.VRMC_vrm.expressions.preset).length).toBe(18);
    expect(vrmJson.extensions.VRMC_springBone.springs.length).toBe(3);

    // Validate VRMA extension
    const vrmaView = new DataView(vrma.buffer);
    const vrmaJson = JSON.parse(
      new TextDecoder().decode(new Uint8Array(vrma.buffer, 20, vrmaView.getUint32(12, true)))
    );
    expect(vrmaJson.extensionsUsed).toContain('VRMC_vrm_animation');
    expect(vrmaJson.animations.length).toBe(1);

    // Save real sample exports to exports/ directory as deliverable fixtures
    const outDir = path.resolve(process.cwd(), 'exports');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'charforge-upgraded-animated.glb'), Buffer.from(glb.buffer));
    fs.writeFileSync(path.join(outDir, 'charforge-upgraded-vrm1.vrm'), Buffer.from(vrm.buffer));
    fs.writeFileSync(path.join(outDir, 'charforge-walk.vrma'), Buffer.from(vrma.buffer));
  });
});
