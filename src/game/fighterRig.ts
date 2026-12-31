import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getCosmeticById, getFighterById } from '../shared/catalog.ts';
import type { FighterId, FighterRuntimeSnapshot } from '../shared/protocol.ts';
import {
  createFighterSkinAlbedo,
  type ArenaTextureSet,
  type FighterSkinTexturePair,
} from './arenaTextures.ts';
import type { VictoryCutsceneFrame } from './victoryCutscene.ts';

export interface ArticulatedBoxerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  skeleton: THREE.Skeleton;
  contactShadow: THREE.Mesh;
  skinMat: THREE.MeshStandardMaterial;
  trunksMat: THREE.MeshPhysicalMaterial;
  trimMat: THREE.MeshStandardMaterial;
  gloveMat: THREE.MeshStandardMaterial;
  gloveAccentMat: THREE.MeshStandardMaterial;
  currentFighterId: FighterId;
  currentGloveId: string;
  walkPhase: number;
  isExternalModel: boolean;
  loadExternalGlb: (url: string) => Promise<boolean>;
  applyAppearance: (fighterId: FighterId, gloveId: string) => void;
  updateFromState: (state: FighterRuntimeSnapshot, dt: number, elapsedSec: number) => void;
  updateVictoryCutscene: (
    frame: VictoryCutsceneFrame,
    isWinner: boolean,
    state: FighterRuntimeSnapshot,
    dt: number,
  ) => void;
  getWaistWorldAnchor: (posOut: THREE.Vector3, quatOut: THREE.Quaternion) => void;
  getHandsMidpointWorldAnchor: (posOut: THREE.Vector3, quatOut: THREE.Quaternion) => void;
  dispose: () => void;
}

interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  offsetX?: number;
  offsetZ?: number;
  /** Optional custom radial sculpting function(angleRad) returning [dx, dz] in local ring space */
  sculpt?: (angle: number) => [number, number];
  /** Up to 4 bone indices & weights (normalized automatically) */
  bones: Array<[number, number]>;
}

/**
 * Generates a continuous, smooth, vertex-weighted anatomical BufferGeometry loft
 * with proper normals, UVs, and linear-blend skinning attributes (zero joint seams).
 */
function buildSkinnedLoftGeometry(
  rings: LoftRing[],
  radialSegments: number,
  capBottom = false,
  capTop = false,
): THREE.BufferGeometry {
  const numRings = rings.length;
  const stride = radialSegments + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const v = r / Math.max(1, numRings - 1);
    const ox = ring.offsetX ?? 0;
    const oz = ring.offsetZ ?? 0;

    // Normalize up to 4 bone weights
    const bIdx = [0, 0, 0, 0];
    const bWgt = [0, 0, 0, 0];
    let wSum = 0;
    for (let k = 0; k < Math.min(4, ring.bones.length); k++) {
      bIdx[k] = ring.bones[k][0];
      bWgt[k] = Math.max(0, ring.bones[k][1]);
      wSum += bWgt[k];
    }
    if (wSum > 0) {
      for (let k = 0; k < 4; k++) bWgt[k] /= wSum;
    } else {
      bWgt[0] = 1;
    }

    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const theta = u * Math.PI * 2;
      // theta = 0 -> +X, theta = PI/2 -> +Z (front), theta = PI -> -X, theta = 3PI/2 -> -Z (back)
      let x = Math.cos(theta) * ring.rx;
      let z = Math.sin(theta) * ring.rz;
      if (ring.sculpt) {
        const [dx, dz] = ring.sculpt(theta);
        x += dx;
        z += dz;
      }
      positions.push(x + ox, ring.y, z + oz);
      uvs.push(u, v);
      skinIndices.push(bIdx[0], bIdx[1], bIdx[2], bIdx[3]);
      skinWeights.push(bWgt[0], bWgt[1], bWgt[2], bWgt[3]);
    }
  }

  const ascendingY = numRings >= 2 ? rings[numRings - 1].y >= rings[0].y : true;

  for (let r = 0; r < numRings - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      // Always guarantee outward-facing CCW normals regardless of whether rings progress bottom-to-top or top-to-bottom
      if (ascendingY) {
        indices.push(a, c, b);
        indices.push(b, c, d);
      } else {
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }
  }

  if (capBottom) {
    const first = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(first.offsetX ?? 0, first.y, first.offsetZ ?? 0);
    uvs.push(0.5, 0);
    const bIdx = [0, 0, 0, 0];
    const bWgt = [0, 0, 0, 0];
    let wSum = 0;
    for (let k = 0; k < Math.min(4, first.bones.length); k++) {
      bIdx[k] = first.bones[k][0];
      bWgt[k] = first.bones[k][1];
      wSum += bWgt[k];
    }
    if (wSum > 0) for (let k = 0; k < 4; k++) bWgt[k] /= wSum;
    else bWgt[0] = 1;
    skinIndices.push(bIdx[0], bIdx[1], bIdx[2], bIdx[3]);
    skinWeights.push(bWgt[0], bWgt[1], bWgt[2], bWgt[3]);
    for (let s = 0; s < radialSegments; s++) {
      if (ascendingY) {
        indices.push(centerIdx, s, s + 1);
      } else {
        indices.push(centerIdx, s + 1, s);
      }
    }
  }

  if (capTop) {
    const last = rings[numRings - 1];
    const topStart = (numRings - 1) * stride;
    const centerIdx = positions.length / 3;
    positions.push(last.offsetX ?? 0, last.y, last.offsetZ ?? 0);
    uvs.push(0.5, 1);
    const bIdx = [0, 0, 0, 0];
    const bWgt = [0, 0, 0, 0];
    let wSum = 0;
    for (let k = 0; k < Math.min(4, last.bones.length); k++) {
      bIdx[k] = last.bones[k][0];
      bWgt[k] = last.bones[k][1];
      wSum += bWgt[k];
    }
    if (wSum > 0) for (let k = 0; k < 4; k++) bWgt[k] /= wSum;
    else bWgt[0] = 1;
    skinIndices.push(bIdx[0], bIdx[1], bIdx[2], bIdx[3]);
    skinWeights.push(bWgt[0], bWgt[1], bWgt[2], bWgt[3]);
    for (let s = 0; s < radialSegments; s++) {
      if (ascendingY) {
        indices.push(centerIdx, topStart + s + 1, topStart + s);
      } else {
        indices.push(centerIdx, topStart + s, topStart + s + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Static (non-skinned) contoured loft geometry for sculpted head, leather gloves, and boxing boots.
 */
function buildStaticLoftGeometry(
  rings: Array<{
    y: number;
    rx: number;
    rz: number;
    offsetX?: number;
    offsetZ?: number;
    sculpt?: (angle: number) => [number, number];
  }>,
  radialSegments: number,
  capBottom = true,
  capTop = true,
): THREE.BufferGeometry {
  const skinnedLike: LoftRing[] = rings.map((r) => ({ ...r, bones: [[0, 1]] }));
  const geo = buildSkinnedLoftGeometry(skinnedLike, radialSegments, capBottom, capTop);
  geo.deleteAttribute('skinIndex');
  geo.deleteAttribute('skinWeight');
  return geo;
}

// Bone index map for the 19-bone anatomical human skeleton
const BONE = {
  ROOT: 0,
  HIPS: 1,
  SPINE: 2,
  CHEST: 3,
  NECK: 4,
  HEAD: 5,
  L_CLAVICLE: 6,
  L_SHOULDER: 7,
  L_ELBOW: 8,
  L_WRIST: 9,
  R_CLAVICLE: 10,
  R_SHOULDER: 11,
  R_ELBOW: 12,
  R_WRIST: 13,
  L_HIP: 14,
  L_KNEE: 15,
  L_ANKLE: 16,
  R_HIP: 17,
  R_KNEE: 18,
  R_ANKLE: 19,
} as const;

export function createBoxerRig(
  fighterId: FighterId,
  gloveId: string,
  textures: ArenaTextureSet,
  castShadow: boolean,
  maxAnisotropy = 4,
): ArticulatedBoxerRig {
  const archetype = getFighterById(fighterId);
  const cosmetic = getCosmeticById(gloveId);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let skinAlbedoPair: FighterSkinTexturePair = createFighterSkinAlbedo(
    archetype.skinTone,
    maxAnisotropy,
  );

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Realistic PBR Materials ---
  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skinAlbedoPair.albedo,
      bumpMap: textures.skinBump,
      bumpScale: 0.004,
      roughnessMap: textures.skinRoughness,
      roughness: 0.84,
      metalness: 0.0,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    }),
  );

  // Championship satin boxing shorts with fabric weave & realistic textile sheen
  const trunksMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(archetype.trunksPrimary),
      bumpMap: textures.fabricBump,
      bumpScale: 0.01,
      roughness: 0.58,
      metalness: 0.04,
      sheen: 0.42,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color(0xe2e8f0),
      side: THREE.DoubleSide,
    }),
  );

  // Subtle champagne-metallic / corner-color embroidery trim (no garish glow)
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(archetype.trunksTrim),
      bumpMap: textures.fabricBump,
      bumpScale: 0.005,
      roughness: 0.34,
      metalness: 0.42,
      emissive: new THREE.Color(archetype.trunksTrim),
      emissiveIntensity: 0.06,
    }),
  );

  const goldEmblemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a853,
      roughness: 0.32,
      metalness: 0.72,
    }),
  );

  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(archetype.hairColor),
      bumpMap: textures.skinBump,
      bumpScale: 0.008,
      roughness: 0.86,
      metalness: 0.02,
    }),
  );

  const lipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(archetype.skinTone).multiplyScalar(0.74).lerp(new THREE.Color(0x9a4c4c), 0.3),
      roughness: 0.52,
      metalness: 0.01,
    }),
  );

  const scleraMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeae6df,
      roughness: 0.22,
      metalness: 0.0,
    }),
  );

  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d1612,
      roughness: 0.12,
      metalness: 0.05,
    }),
  );

  // Cotton wrist hand-wraps peeking beneath the leather glove cuff
  const wrapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8e6df,
      bumpMap: textures.fabricBump,
      bumpScale: 0.008,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  // Full-grain pebbled cowhide leather 10oz gloves
  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(cosmetic.primaryHex),
      bumpMap: textures.gloveBump,
      bumpScale: 0.009,
      roughnessMap: textures.gloveRoughness,
      roughness: 0.44,
      metalness: 0.08,
    }),
  );

  const gloveAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(cosmetic.accentHex),
      bumpMap: textures.gloveBump,
      bumpScale: 0.006,
      roughness: 0.48,
      metalness: 0.18,
    }),
  );

  // High-top matte suede/leather boxing boots
  const bootMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(archetype.bootsColor),
      bumpMap: textures.gloveBump,
      bumpScale: 0.005,
      roughness: 0.68,
      metalness: 0.08,
    }),
  );

  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd6d9df,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );

  const laceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce1e8,
      roughness: 0.85,
      metalness: 0.0,
    }),
  );

  // --- Root & Grounded Contact Shadows ---
  const root = new THREE.Group();
  root.scale.set(
    archetype.shoulderScale,
    archetype.heightScale,
    archetype.shoulderScale,
  );

  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.62, 24)),
    shadowMat,
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.012;
  root.add(contactShadow);

  // Dual individual boot contact shadows so both feet visibly ground onto the canvas
  const footShadowGeo = trackGeo(new THREE.CircleGeometry(0.24, 18));
  const footShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
    }),
  );
  const leftFootShadow = new THREE.Mesh(footShadowGeo, footShadowMat);
  leftFootShadow.rotation.x = -Math.PI / 2;
  leftFootShadow.position.set(0.11, 0.014, 0.04);
  root.add(leftFootShadow);

  const rightFootShadow = new THREE.Mesh(footShadowGeo, footShadowMat);
  rightFootShadow.rotation.x = -Math.PI / 2;
  rightFootShadow.position.set(-0.11, 0.014, 0.04);
  root.add(rightFootShadow);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Container for procedural sculpted rig (can be swapped cleanly by loadExternalGlb)
  const proceduralGroup = new THREE.Group();
  bodyPivot.add(proceduralGroup);

  // --- Build 20-Bone Anatomical Human Skeleton (Bind Pose) ---
  const bones: THREE.Bone[] = Array.from({ length: 20 }, () => new THREE.Bone());
  bones[BONE.ROOT].name = 'Root';
  bones[BONE.HIPS].name = 'Hips';
  bones[BONE.SPINE].name = 'Spine';
  bones[BONE.CHEST].name = 'Chest';
  bones[BONE.NECK].name = 'Neck';
  bones[BONE.HEAD].name = 'Head';
  bones[BONE.L_CLAVICLE].name = 'LClavicle';
  bones[BONE.L_SHOULDER].name = 'LShoulder';
  bones[BONE.L_ELBOW].name = 'LElbow';
  bones[BONE.L_WRIST].name = 'LWrist';
  bones[BONE.R_CLAVICLE].name = 'RClavicle';
  bones[BONE.R_SHOULDER].name = 'RShoulder';
  bones[BONE.R_ELBOW].name = 'RElbow';
  bones[BONE.R_WRIST].name = 'RWrist';
  bones[BONE.L_HIP].name = 'LHip';
  bones[BONE.L_KNEE].name = 'LKnee';
  bones[BONE.L_ANKLE].name = 'LAnkle';
  bones[BONE.R_HIP].name = 'RHip';
  bones[BONE.R_KNEE].name = 'RKnee';
  bones[BONE.R_ANKLE].name = 'RAnkle';

  // Exact anatomical bind-pose offsets (total height ~1.82m)
  bones[BONE.ROOT].position.set(0, 0, 0);
  bones[BONE.HIPS].position.set(0, 0.96, 0);
  bones[BONE.SPINE].position.set(0, 0.16, 0); // world y = 1.12
  bones[BONE.CHEST].position.set(0, 0.21, 0); // world y = 1.33
  bones[BONE.NECK].position.set(0, 0.20, 0.008); // world y = 1.53
  bones[BONE.HEAD].position.set(0, 0.11, 0.01); // world y = 1.64

  // Left arm chain (+X side)
  bones[BONE.L_CLAVICLE].position.set(0.065, 0.145, 0);
  bones[BONE.L_SHOULDER].position.set(0.155, -0.015, -0.005); // world (0.22, 1.46, -0.005)
  bones[BONE.L_ELBOW].position.set(0, -0.295, -0.01); // world y = 1.165
  bones[BONE.L_WRIST].position.set(0, -0.265, 0.01); // world y = 0.90

  // Right arm chain (-X side)
  bones[BONE.R_CLAVICLE].position.set(-0.065, 0.145, 0);
  bones[BONE.R_SHOULDER].position.set(-0.155, -0.015, -0.005);
  bones[BONE.R_ELBOW].position.set(0, -0.295, -0.01);
  bones[BONE.R_WRIST].position.set(0, -0.265, 0.01);

  // Left leg chain (+X side)
  bones[BONE.L_HIP].position.set(0.105, -0.025, 0); // world y = 0.935
  bones[BONE.L_KNEE].position.set(0, -0.435, 0.008); // world y = 0.50
  bones[BONE.L_ANKLE].position.set(0, -0.425, -0.012); // world y = 0.075

  // Right leg chain (-X side)
  bones[BONE.R_HIP].position.set(-0.105, -0.025, 0);
  bones[BONE.R_KNEE].position.set(0, -0.435, 0.008);
  bones[BONE.R_ANKLE].position.set(0, -0.425, -0.012);

  // Assemble bone hierarchy
  bones[BONE.ROOT].add(bones[BONE.HIPS]);
  bones[BONE.HIPS].add(bones[BONE.SPINE]);
  bones[BONE.SPINE].add(bones[BONE.CHEST]);
  bones[BONE.CHEST].add(bones[BONE.NECK]);
  bones[BONE.NECK].add(bones[BONE.HEAD]);

  bones[BONE.CHEST].add(bones[BONE.L_CLAVICLE]);
  bones[BONE.L_CLAVICLE].add(bones[BONE.L_SHOULDER]);
  bones[BONE.L_SHOULDER].add(bones[BONE.L_ELBOW]);
  bones[BONE.L_ELBOW].add(bones[BONE.L_WRIST]);

  bones[BONE.CHEST].add(bones[BONE.R_CLAVICLE]);
  bones[BONE.R_CLAVICLE].add(bones[BONE.R_SHOULDER]);
  bones[BONE.R_SHOULDER].add(bones[BONE.R_ELBOW]);
  bones[BONE.R_ELBOW].add(bones[BONE.R_WRIST]);

  bones[BONE.HIPS].add(bones[BONE.L_HIP]);
  bones[BONE.L_HIP].add(bones[BONE.L_KNEE]);
  bones[BONE.L_KNEE].add(bones[BONE.L_ANKLE]);

  bones[BONE.HIPS].add(bones[BONE.R_HIP]);
  bones[BONE.R_HIP].add(bones[BONE.R_KNEE]);
  bones[BONE.R_KNEE].add(bones[BONE.R_ANKLE]);

  proceduralGroup.add(bones[BONE.ROOT]);
  bones[BONE.ROOT].updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // --- 1. Continuous Anatomical Torso + Neck SkinnedMesh ---
  const torsoRings: LoftRing[] = [
    // Lower pelvis (tucked cleanly inside trunks)
    { y: 0.88, rx: 0.165, rz: 0.118, offsetZ: -0.005, bones: [[BONE.HIPS, 1]] },
    // Hip crest / glutes
    {
      y: 0.96,
      rx: 0.172,
      rz: 0.122,
      offsetZ: -0.008,
      sculpt: (t) => {
        const back = Math.max(0, -Math.sin(t));
        const gluteSplit = Math.pow(back, 2) * (Math.abs(Math.cos(t)) * 0.016 - 0.008);
        return [0, -gluteSplit];
      },
      bones: [[BONE.HIPS, 0.92], [BONE.SPINE, 0.08]],
    },
    // Narrow athletic waist + obliques + lower abs
    {
      y: 1.06,
      rx: 0.156,
      rz: 0.112,
      offsetZ: 0.002,
      sculpt: (t) => {
        const front = Math.max(0, Math.sin(t));
        const abs = Math.pow(front, 2) * (0.009 * Math.abs(Math.cos(t * 2)) - 0.003);
        const spineGroove = Math.pow(Math.max(0, -Math.sin(t)), 6) * 0.012;
        return [0, abs + spineGroove];
      },
      bones: [[BONE.HIPS, 0.45], [BONE.SPINE, 0.55]],
    },
    // Mid-abdominals / lower ribcage
    {
      y: 1.15,
      rx: 0.168,
      rz: 0.12,
      offsetZ: 0.006,
      sculpt: (t) => {
        const front = Math.max(0, Math.sin(t));
        const sixPack = Math.pow(front, 2.2) * (Math.cos(t * 4) * 0.0045 + 0.006);
        const spineGroove = Math.pow(Math.max(0, -Math.sin(t)), 6) * 0.014;
        return [0, sixPack + spineGroove];
      },
      bones: [[BONE.SPINE, 0.72], [BONE.CHEST, 0.28]],
    },
    // Lower chest / widening V-taper lats
    {
      y: 1.24,
      rx: 0.194,
      rz: 0.132,
      offsetZ: 0.008,
      sculpt: (t) => {
        const front = Math.max(0, Math.sin(t));
        const pecBottom = Math.pow(front, 2) * (0.014 * Math.sin(Math.abs(Math.cos(t)) * Math.PI));
        const latFlare = Math.pow(Math.abs(Math.cos(t)), 3) * 0.012;
        const spineGroove = Math.pow(Math.max(0, -Math.sin(t)), 5) * 0.016;
        return [Math.sign(Math.cos(t)) * latFlare, pecBottom + spineGroove];
      },
      bones: [[BONE.SPINE, 0.25], [BONE.CHEST, 0.75]],
    },
    // Full pectoral crest & broad upper lats
    {
      y: 1.34,
      rx: 0.218,
      rz: 0.14,
      offsetZ: 0.012,
      sculpt: (t) => {
        const front = Math.max(0, Math.sin(t));
        // Twin pectoral lobes with subtle sternum cleft
        const pecLobes = Math.pow(front, 1.8) * Math.pow(Math.sin(Math.abs(Math.cos(t)) * Math.PI), 0.7) * 0.028;
        const sternumDip = Math.pow(front, 8) * -0.014;
        const backScapula = Math.pow(Math.max(0, -Math.sin(t)), 2) * (0.012 * Math.abs(Math.sin(t * 2)) - 0.01);
        return [0, pecLobes + sternumDip - backScapula];
      },
      bones: [[BONE.CHEST, 0.94], [BONE.SPINE, 0.06]],
    },
    // Upper chest / collarbone shelf
    {
      y: 1.43,
      rx: 0.214,
      rz: 0.125,
      offsetZ: 0.005,
      sculpt: (t) => {
        const front = Math.max(0, Math.sin(t));
        const upperPec = Math.pow(front, 2) * 0.012;
        return [0, upperPec];
      },
      bones: [[BONE.CHEST, 0.85], [BONE.NECK, 0.15]],
    },
    // Trapezius slope into neck
    {
      y: 1.50,
      rx: 0.145,
      rz: 0.095,
      offsetZ: -0.004,
      bones: [[BONE.CHEST, 0.35], [BONE.NECK, 0.65]],
    },
    // Neck base (muscular sternocleidomastoid taper)
    {
      y: 1.55,
      rx: 0.072,
      rz: 0.072,
      offsetZ: 0.005,
      bones: [[BONE.NECK, 0.85], [BONE.HEAD, 0.15]],
    },
    // Upper neck under jawline
    {
      y: 1.635,
      rx: 0.062,
      rz: 0.066,
      offsetZ: 0.014,
      bones: [[BONE.NECK, 0.25], [BONE.HEAD, 0.75]],
    },
  ];

  const torsoGeo = trackGeo(buildSkinnedLoftGeometry(torsoRings, 28, true, true));
  const torsoMesh = new THREE.SkinnedMesh(torsoGeo, skinMat);
  torsoMesh.castShadow = castShadow;
  torsoMesh.receiveShadow = true;
  torsoMesh.frustumCulled = false;
  torsoMesh.bind(skeleton);
  proceduralGroup.add(torsoMesh);

  // --- 2. Continuous Anatomical Left & Right Arm SkinnedMeshes ---
  const buildArmSkinnedMesh = (side: 1 | -1) => {
    const clav = side === 1 ? BONE.L_CLAVICLE : BONE.R_CLAVICLE;
    const sh = side === 1 ? BONE.L_SHOULDER : BONE.R_SHOULDER;
    const el = side === 1 ? BONE.L_ELBOW : BONE.R_ELBOW;
    const wr = side === 1 ? BONE.L_WRIST : BONE.R_WRIST;

    // Shoulder world center is (side * 0.22, 1.46, -0.005)
    const sx = side * 0.22;
    const armRings: LoftRing[] = [
      // Embedded smoothly inside upper chest/deltoid root so high punches never gap
      {
        y: 1.485,
        rx: 0.065,
        rz: 0.072,
        offsetX: sx - side * 0.048,
        offsetZ: -0.004,
        bones: [[BONE.CHEST, 0.55], [clav, 0.35], [sh, 0.1]],
      },
      // Full rounded deltoid cap
      {
        y: 1.44,
        rx: 0.079,
        rz: 0.082,
        offsetX: sx + side * 0.008,
        offsetZ: -0.004,
        sculpt: (t) => {
          const outer = Math.max(0, side * Math.cos(t));
          return [side * Math.pow(outer, 2) * 0.012, 0];
        },
        bones: [[clav, 0.25], [sh, 0.75]],
      },
      // Lower deltoid insertion
      {
        y: 1.36,
        rx: 0.067,
        rz: 0.072,
        offsetX: sx + side * 0.008,
        offsetZ: -0.006,
        bones: [[sh, 0.96], [clav, 0.04]],
      },
      // Sculpted biceps peak (front +Z) & triceps horseshoe (back -Z)
      {
        y: 1.28,
        rx: 0.059,
        rz: 0.068,
        offsetX: sx + side * 0.004,
        offsetZ: -0.007,
        sculpt: (t) => {
          const biceps = Math.pow(Math.max(0, Math.sin(t)), 2) * 0.011;
          const triceps = Math.pow(Math.max(0, -Math.sin(t)), 2) * 0.009;
          return [0, biceps - triceps];
        },
        bones: [[sh, 0.88], [el, 0.12]],
      },
      // Elbow joint (smooth 50/50 blend eliminates pinch)
      {
        y: 1.165,
        rx: 0.051,
        rz: 0.053,
        offsetX: sx,
        offsetZ: -0.013,
        bones: [[sh, 0.48], [el, 0.52]],
      },
      // Upper forearm brachioradialis swell
      {
        y: 1.09,
        rx: 0.054,
        rz: 0.057,
        offsetX: sx,
        offsetZ: -0.008,
        bones: [[sh, 0.1], [el, 0.9]],
      },
      // Mid forearm taper
      {
        y: 0.99,
        rx: 0.044,
        rz: 0.046,
        offsetX: sx,
        offsetZ: -0.003,
        bones: [[el, 0.78], [wr, 0.22]],
      },
      // Wrist inside cotton wrap
      {
        y: 0.91,
        rx: 0.036,
        rz: 0.034,
        offsetX: sx,
        offsetZ: 0.0,
        bones: [[el, 0.18], [wr, 0.82]],
      },
    ];

    const armGeo = trackGeo(buildSkinnedLoftGeometry(armRings, 18, true, true));
    const armMesh = new THREE.SkinnedMesh(armGeo, skinMat);
    armMesh.castShadow = castShadow;
    armMesh.receiveShadow = true;
    armMesh.frustumCulled = false;
    armMesh.bind(skeleton);
    proceduralGroup.add(armMesh);
  };
  buildArmSkinnedMesh(1);
  buildArmSkinnedMesh(-1);

  // --- 3. Continuous Anatomical Left & Right Leg SkinnedMeshes ---
  const buildLegSkinnedMesh = (side: 1 | -1) => {
    const hip = side === 1 ? BONE.L_HIP : BONE.R_HIP;
    const knee = side === 1 ? BONE.L_KNEE : BONE.R_KNEE;
    const ankle = side === 1 ? BONE.L_ANKLE : BONE.R_ANKLE;
    const lx = side * 0.105;

    const legRings: LoftRing[] = [
      // Upper thigh tucked cleanly inside satin trunks
      {
        y: 0.88,
        rx: 0.088,
        rz: 0.094,
        offsetX: lx,
        offsetZ: 0.0,
        bones: [[BONE.HIPS, 0.28], [hip, 0.72]],
      },
      // Mid quadriceps sweep (front) & hamstring fullness (back)
      {
        y: 0.71,
        rx: 0.081,
        rz: 0.088,
        offsetX: lx,
        offsetZ: 0.004,
        sculpt: (t) => {
          const quad = Math.pow(Math.max(0, Math.sin(t)), 2) * 0.01;
          return [0, quad];
        },
        bones: [[hip, 0.94], [knee, 0.06]],
      },
      // Lower vastus medialis above knee
      {
        y: 0.58,
        rx: 0.066,
        rz: 0.07,
        offsetX: lx,
        offsetZ: 0.007,
        bones: [[hip, 0.78], [knee, 0.22]],
      },
      // Anatomical knee & patella
      {
        y: 0.50,
        rx: 0.058,
        rz: 0.062,
        offsetX: lx,
        offsetZ: 0.009,
        sculpt: (t) => {
          const patella = Math.pow(Math.max(0, Math.sin(t)), 4) * 0.008;
          return [0, patella];
        },
        bones: [[hip, 0.45], [knee, 0.55]],
      },
      // Gastrocnemius calf peak (back -Z)
      {
        y: 0.37,
        rx: 0.062,
        rz: 0.068,
        offsetX: lx,
        offsetZ: -0.004,
        sculpt: (t) => {
          const calf = Math.pow(Math.max(0, -Math.sin(t)), 2) * 0.015;
          return [0, -calf];
        },
        bones: [[knee, 0.9], [ankle, 0.1]],
      },
      // Lower shin / Achilles tendon taper into high-top boot
      {
        y: 0.22,
        rx: 0.047,
        rz: 0.052,
        offsetX: lx,
        offsetZ: -0.005,
        bones: [[knee, 0.65], [ankle, 0.35]],
      },
      // Ankle inside boot shaft
      {
        y: 0.09,
        rx: 0.042,
        rz: 0.045,
        offsetX: lx,
        offsetZ: -0.004,
        bones: [[knee, 0.15], [ankle, 0.85]],
      },
    ];

    const legGeo = trackGeo(buildSkinnedLoftGeometry(legRings, 18, true, true));
    const legMesh = new THREE.SkinnedMesh(legGeo, skinMat);
    legMesh.castShadow = castShadow;
    legMesh.receiveShadow = true;
    legMesh.frustumCulled = false;
    legMesh.bind(skeleton);
    proceduralGroup.add(legMesh);
  };
  buildLegSkinnedMesh(1);
  buildLegSkinnedMesh(-1);

  // --- 4. Continuous Satin Championship Boxing Trunks (Skinned to Hips + Thighs) ---
  const trunksPelvisRings: LoftRing[] = [
    { y: 1.055, rx: 0.164, rz: 0.121, offsetZ: 0.002, bones: [[BONE.HIPS, 0.72], [BONE.SPINE, 0.28]] },
    { y: 0.995, rx: 0.177, rz: 0.130, offsetZ: -0.004, bones: [[BONE.HIPS, 0.96], [BONE.SPINE, 0.04]] },
    { y: 0.915, rx: 0.194, rz: 0.142, offsetZ: -0.006, bones: [[BONE.HIPS, 0.92], [BONE.L_HIP, 0.04], [BONE.R_HIP, 0.04]] },
    { y: 0.855, rx: 0.188, rz: 0.135, offsetZ: -0.004, bones: [[BONE.HIPS, 0.82], [BONE.L_HIP, 0.09], [BONE.R_HIP, 0.09]] },
  ];
  const trunksPelvisMesh = new THREE.SkinnedMesh(
    trackGeo(buildSkinnedLoftGeometry(trunksPelvisRings, 24, true, false)),
    trunksMat,
  );
  trunksPelvisMesh.castShadow = castShadow;
  trunksPelvisMesh.receiveShadow = true;
  trunksPelvisMesh.frustumCulled = false;
  trunksPelvisMesh.bind(skeleton);
  proceduralGroup.add(trunksPelvisMesh);

  // Satin flared boxing trunk legs (skin-weighted cleanly to hips & thighs)
  for (const side of [1, -1] as const) {
    const hipBone = side === 1 ? BONE.L_HIP : BONE.R_HIP;
    const lx = side * 0.105;
    const shortLegRings: LoftRing[] = [
      { y: 0.935, rx: 0.106, rz: 0.118, offsetX: lx, offsetZ: -0.002, bones: [[BONE.HIPS, 0.55], [hipBone, 0.45]] },
      { y: 0.82, rx: 0.112, rz: 0.120, offsetX: lx + side * 0.006, offsetZ: 0.0, bones: [[BONE.HIPS, 0.2], [hipBone, 0.8]] },
      { y: 0.675, rx: 0.115, rz: 0.118, offsetX: lx + side * 0.008, offsetZ: 0.004, bones: [[hipBone, 0.96], [BONE.HIPS, 0.04]] },
    ];
    const legDrape = new THREE.SkinnedMesh(
      trackGeo(buildSkinnedLoftGeometry(shortLegRings, 18, false, false)),
      trunksMat,
    );
    legDrape.castShadow = castShadow;
    legDrape.receiveShadow = true;
    legDrape.frustumCulled = false;
    legDrape.bind(skeleton);
    proceduralGroup.add(legDrape);

    // Side championship stripe ribbon attached cleanly to hip bone
    const stripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.016, 0.245, 0.042)),
      trimMat,
    );
    stripe.position.set(side * 0.115, -0.135, 0.002);
    bones[hipBone].add(stripe);
  }

  // Thick elastic championship waistband + front woven patch (attached to Hips bone)
  const waistbandRings = [
    { y: 0.105, rx: 0.168, rz: 0.126, offsetZ: 0.002 },
    { y: 0.072, rx: 0.174, rz: 0.130, offsetZ: 0.001 },
    { y: 0.038, rx: 0.179, rz: 0.133, offsetZ: -0.001 },
  ];
  const waistband = new THREE.Mesh(
    trackGeo(buildStaticLoftGeometry(waistbandRings, 24, false, false)),
    trimMat,
  );
  bones[BONE.HIPS].add(waistband);

  const beltPatch = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.088, 0.044, 0.014)),
    goldEmblemMat,
  );
  beltPatch.position.set(0, 0.072, 0.132);
  bones[BONE.HIPS].add(beltPatch);

  // --- 5. Sculpted Anatomical Head & Facial Features (Attached to Head Bone) ---
  const headRig = new THREE.Group();
  bones[BONE.HEAD].add(headRig);

  // Sculpted human skull + cheekbones + tapered jaw & chin
  const headRings: Parameters<typeof buildStaticLoftGeometry>[0] = [
    // Chin base
    { y: -0.025, rx: 0.042, rz: 0.046, offsetZ: 0.036 },
    // Jawline & chin taper
    {
      y: 0.005,
      rx: 0.068,
      rz: 0.078,
      offsetZ: 0.024,
      sculpt: (t) => {
        const chin = Math.pow(Math.max(0, Math.sin(t)), 4) * 0.014;
        const jawAngles = Math.pow(Math.abs(Math.cos(t)), 3) * 0.006;
        return [Math.sign(Math.cos(t)) * jawAngles, chin];
      },
    },
    // Cheekbones & mouth level
    {
      y: 0.045,
      rx: 0.083,
      rz: 0.095,
      offsetZ: 0.014,
      sculpt: (t) => {
        const cheeks = Math.sin(t) > 0.1 ? Math.pow(Math.sin(t * 2), 2) * 0.008 : 0;
        return [0, cheeks];
      },
    },
    // Eye sockets & brow ridge
    {
      y: 0.088,
      rx: 0.086,
      rz: 0.102,
      offsetZ: 0.006,
      sculpt: (t) => {
        // Subtle recessed eye sockets flanking nose bridge
        const eyeAngle = Math.abs(Math.cos(t));
        const inFront = Math.max(0, Math.sin(t));
        const socketRecess =
          inFront > 0.65 && eyeAngle > 0.18 && eyeAngle < 0.62 ? -0.009 : 0;
        return [0, socketRecess];
      },
    },
    // Forehead & brow crest
    {
      y: 0.125,
      rx: 0.087,
      rz: 0.105,
      offsetZ: 0.002,
      sculpt: (t) => {
        const brow = Math.pow(Math.max(0, Math.sin(t)), 3) * 0.006;
        return [0, brow];
      },
    },
    // Upper cranium
    { y: 0.165, rx: 0.074, rz: 0.092, offsetZ: -0.004 },
    // Crown
    { y: 0.194, rx: 0.036, rz: 0.044, offsetZ: -0.006 },
  ];
  const skullMesh = new THREE.Mesh(
    trackGeo(buildStaticLoftGeometry(headRings, 24, true, true)),
    skinMat,
  );
  skullMesh.castShadow = castShadow;
  skullMesh.receiveShadow = true;
  headRig.add(skullMesh);

  // Sculpted nasal bridge & tip
  const noseGeo = trackGeo(
    buildStaticLoftGeometry(
      [
        { y: -0.016, rx: 0.015, rz: 0.018, offsetZ: 0.006 },
        { y: 0.004, rx: 0.012, rz: 0.016, offsetZ: 0.004 },
        { y: 0.028, rx: 0.009, rz: 0.011, offsetZ: 0.0 },
      ],
      10,
      true,
      true,
    ),
  );
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, 0.068, 0.102);
  nose.rotation.x = -0.18;
  headRig.add(nose);

  // Subtle sculpted upper & lower lips
  const lipGeo = trackGeo(new THREE.CapsuleGeometry(0.0065, 0.026, 4, 8));
  const upperLip = new THREE.Mesh(lipGeo, lipMat);
  upperLip.rotation.z = Math.PI / 2;
  upperLip.position.set(0, 0.031, 0.099);
  headRig.add(upperLip);

  const lowerLip = new THREE.Mesh(lipGeo, lipMat);
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.scale.set(0.92, 0.85, 0.9);
  lowerLip.position.set(0, 0.021, 0.097);
  headRig.add(lowerLip);

  // Realistic recessed eyes + brows + ears
  const eyeBallGeo = trackGeo(new THREE.SphereGeometry(0.0115, 10, 8));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.0062, 8, 8));
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.0055, 0.026, 4, 8));
  const earGeo = trackGeo(new THREE.SphereGeometry(0.019, 10, 8));

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeBallGeo, scleraMat);
    eye.position.set(side * 0.031, 0.09, 0.092);
    headRig.add(eye);

    const iris = new THREE.Mesh(pupilGeo, irisMat);
    iris.position.set(side * 0.031, 0.09, 0.1005);
    headRig.add(iris);

    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.position.set(side * 0.032, 0.108, 0.098);
    brow.rotation.z = Math.PI / 2 - side * 0.12;
    headRig.add(brow);

    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(side * 0.087, 0.075, -0.002);
    ear.scale.set(0.42, 1.25, 0.72);
    headRig.add(ear);
  }

  // Distinctive Fighter Hairstyles (switched cleanly in applyAppearance)
  const hairStyleGroup = new THREE.Group();
  headRig.add(hairStyleGroup);

  // Style A: Sharp athletic fade crop hugging crown & back of skull (Vanguard)
  const hairFade = new THREE.Group();
  const fadeCap = new THREE.Mesh(
    trackGeo(
      buildStaticLoftGeometry(
        [
          {
            y: 0.095,
            rx: 0.088,
            rz: 0.104,
            offsetZ: -0.008,
            sculpt: (t) => (Math.sin(t) > 0.35 ? [0, -0.022 * Math.sin(t)] : [0, 0]),
          },
          {
            y: 0.132,
            rx: 0.089,
            rz: 0.106,
            offsetZ: -0.004,
            sculpt: (t) => (Math.sin(t) > 0.45 ? [0, -0.006] : [0, 0]),
          },
          { y: 0.168, rx: 0.081, rz: 0.098, offsetZ: -0.005 },
          { y: 0.197, rx: 0.044, rz: 0.054, offsetZ: -0.006 },
          { y: 0.206, rx: 0.012, rz: 0.015, offsetZ: -0.006 },
        ],
        22,
        false,
        true,
      ),
    ),
    hairMat,
  );
  hairFade.add(fadeCap);
  hairStyleGroup.add(hairFade);

  // Style B: Swept-back layered athletic crop hugging temples & nape (Striker)
  const hairSwept = new THREE.Group();
  const sweptBase = new THREE.Mesh(
    trackGeo(
      buildStaticLoftGeometry(
        [
          {
            y: 0.082,
            rx: 0.089,
            rz: 0.105,
            offsetZ: -0.012,
            sculpt: (t) => (Math.sin(t) > 0.25 ? [0, -0.032 * Math.sin(t)] : [0, 0]),
          },
          {
            y: 0.128,
            rx: 0.091,
            rz: 0.108,
            offsetZ: -0.007,
            sculpt: (t) => (Math.sin(t) > 0.4 ? [0, -0.008] : [0, 0]),
          },
          { y: 0.172, rx: 0.085, rz: 0.104, offsetZ: -0.010 },
          { y: 0.204, rx: 0.050, rz: 0.064, offsetZ: -0.012 },
          { y: 0.214, rx: 0.014, rz: 0.018, offsetZ: -0.012 },
        ],
        22,
        false,
        true,
      ),
    ),
    hairMat,
  );
  hairSwept.add(sweptBase);
  hairStyleGroup.add(hairSwept);

  // Style C: Championship close buzz + sculpted short beard (Titan)
  const hairBuzz = new THREE.Group();
  const buzzCap = new THREE.Mesh(
    trackGeo(
      buildStaticLoftGeometry(
        [
          { y: 0.125, rx: 0.0885, rz: 0.105, offsetZ: -0.002 },
          { y: 0.168, rx: 0.077, rz: 0.095, offsetZ: -0.005 },
          { y: 0.198, rx: 0.038, rz: 0.047, offsetZ: -0.006 },
        ],
        20,
        false,
        true,
      ),
    ),
    hairMat,
  );
  const beard = new THREE.Mesh(
    trackGeo(
      buildStaticLoftGeometry(
        [
          { y: -0.028, rx: 0.045, rz: 0.049, offsetZ: 0.037 },
          { y: 0.004, rx: 0.071, rz: 0.080, offsetZ: 0.026 },
          { y: 0.024, rx: 0.074, rz: 0.076, offsetZ: 0.016 },
        ],
        18,
        true,
        false,
      ),
    ),
    hairMat,
  );
  hairBuzz.add(buzzCap, beard);
  hairStyleGroup.add(hairBuzz);

  // Style D: Sleek pulled-back athletic hair + braided bun (Phantom)
  const hairBun = new THREE.Group();
  const sleekCap = new THREE.Mesh(
    trackGeo(
      buildStaticLoftGeometry(
        [
          { y: 0.095, rx: 0.09, rz: 0.108, offsetZ: -0.006 },
          { y: 0.155, rx: 0.088, rz: 0.106, offsetZ: -0.008 },
          { y: 0.198, rx: 0.058, rz: 0.074, offsetZ: -0.008 },
          { y: 0.205, rx: 0.022, rz: 0.03, offsetZ: -0.008 },
        ],
        20,
        false,
        true,
      ),
    ),
    hairMat,
  );
  const bun = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.042, 14, 12)), hairMat);
  bun.position.set(0, 0.115, -0.116);
  bun.scale.set(1.0, 0.92, 0.88);
  const hairTie = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.032, 0.006, 8, 16)), trimMat);
  hairTie.position.set(0, 0.115, -0.094);
  hairBun.add(sleekCap, bun, hairTie);
  hairStyleGroup.add(hairBun);

  const applyHairStyle = (id: FighterId) => {
    hairFade.visible = id === 'vanguard';
    hairSwept.visible = id === 'striker';
    hairBuzz.visible = id === 'titan';
    hairBun.visible = id === 'phantom';
  };
  applyHairStyle(fighterId);

  // --- 6. Authentic Sculpted 10oz Leather Boxing Gloves + Cotton Hand Wraps ---
  const buildGloveAssembly = (side: 1 | -1) => {
    const wristBone = side === 1 ? bones[BONE.L_WRIST] : bones[BONE.R_WRIST];
    const gloveGroup = new THREE.Group();
    wristBone.add(gloveGroup);

    // Cotton athletic wrist wrap visible just above leather cuff
    const cottonWrap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.039, 0.038, 0.055, 14)),
      wrapMat,
    );
    cottonWrap.position.y = 0.025;
    gloveGroup.add(cottonWrap);

    // Structured leather wrist cuff + embroidered trim band
    const cuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.050, 0.046, 0.082, 16)),
      gloveAccentMat,
    );
    cuff.position.y = -0.022;
    cuff.castShadow = castShadow;
    gloveGroup.add(cuff);

    const cuffLabel = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.042, 0.024, 0.012)),
      goldEmblemMat,
    );
    cuffLabel.position.set(0, -0.02, 0.046);
    gloveGroup.add(cuffLabel);

    // Contoured 10oz leather glove body (ergonomically curved fist profile, NOT a sphere)
    const gloveBodyGeo = trackGeo(
      buildStaticLoftGeometry(
        [
          { y: -0.045, rx: 0.052, rz: 0.048, offsetZ: 0.002 },
          { y: -0.088, rx: 0.072, rz: 0.068, offsetZ: 0.014 },
          {
            y: -0.140,
            rx: 0.080,
            rz: 0.076,
            offsetZ: 0.022,
            sculpt: (t) => {
              // Flat striking knuckle surface on outer +Z, curved palm curl on -Z
              const palmCurl = Math.pow(Math.max(0, -Math.sin(t)), 2) * 0.012;
              return [0, palmCurl];
            },
          },
          { y: -0.184, rx: 0.064, rz: 0.060, offsetZ: 0.012 },
          { y: -0.204, rx: 0.030, rz: 0.028, offsetZ: -0.004 },
        ],
        18,
        true,
        true,
      ),
    );
    const gloveBody = new THREE.Mesh(gloveBodyGeo, gloveMat);
    gloveBody.castShadow = castShadow;
    gloveBody.receiveShadow = true;
    gloveGroup.add(gloveBody);

    // Stitched attached leather thumb lock (inner side of glove)
    const thumbGeo = trackGeo(new THREE.CapsuleGeometry(0.026, 0.065, 6, 10));
    const thumb = new THREE.Mesh(thumbGeo, gloveMat);
    thumb.position.set(-side * 0.064, -0.112, 0.026);
    thumb.rotation.z = side * 0.24;
    thumb.rotation.x = 0.28;
    thumb.castShadow = castShadow;
    gloveGroup.add(thumb);

    // Inner palm grip bar accent
    const palmBar = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.016, 0.07, 4, 8)),
      gloveAccentMat,
    );
    palmBar.rotation.z = Math.PI / 2;
    palmBar.position.set(0, -0.12, -0.044);
    gloveGroup.add(palmBar);
  };
  buildGloveAssembly(1);
  buildGloveAssembly(-1);

  // --- 7. High-Top Lace-Up Boxing Boots (Attached to Ankle Bones) ---
  const buildBootAssembly = (side: 1 | -1) => {
    const ankleBone = side === 1 ? bones[BONE.L_ANKLE] : bones[BONE.R_ANKLE];
    const bootGroup = new THREE.Group();
    ankleBone.add(bootGroup);

    // Tapered leather/suede upper boot shaft rising up the lower shin
    const shaftGeo = trackGeo(
      buildStaticLoftGeometry(
        [
          { y: -0.02, rx: 0.048, rz: 0.056, offsetZ: 0.002 },
          { y: 0.06, rx: 0.049, rz: 0.054, offsetZ: 0.0 },
          { y: 0.145, rx: 0.053, rz: 0.057, offsetZ: -0.002 },
          { y: 0.165, rx: 0.052, rz: 0.056, offsetZ: -0.002 },
        ],
        16,
        false,
        false,
      ),
    );
    const shaft = new THREE.Mesh(shaftGeo, bootMat);
    shaft.castShadow = castShadow;
    shaft.receiveShadow = true;
    bootGroup.add(shaft);

    // Padded collar trim around boot top
    const collar = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.053, 0.009, 8, 18)),
      trimMat,
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.162, -0.002);
    bootGroup.add(collar);

    // Sculpted anatomical foot / toe-box (replaces blocky boxes)
    const footGeo = trackGeo(
      buildStaticLoftGeometry(
        [
          { y: -0.064, rx: 0.048, rz: 0.118, offsetZ: 0.048 },
          { y: -0.036, rx: 0.047, rz: 0.112, offsetZ: 0.044 },
          { y: -0.012, rx: 0.043, rz: 0.078, offsetZ: 0.020 },
        ],
        16,
        true,
        true,
      ),
    );
    const footMesh = new THREE.Mesh(footGeo, bootMat);
    footMesh.castShadow = castShadow;
    footMesh.receiveShadow = true;
    bootGroup.add(footMesh);

    // Thin flexible rubber boxing sole resting flush at y = 0.0 (ankle y = 0.075 -> local -0.072)
    const soleGeo = trackGeo(
      buildStaticLoftGeometry(
        [
          { y: -0.074, rx: 0.050, rz: 0.121, offsetZ: 0.049 },
          { y: -0.060, rx: 0.050, rz: 0.120, offsetZ: 0.048 },
        ],
        16,
        true,
        true,
      ),
    );
    const soleMesh = new THREE.Mesh(soleGeo, soleMat);
    bootGroup.add(soleMesh);

    // Crisscross boot lace rungs along front instep
    const laceGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.006, 0.012));
    for (let i = 0; i < 5; i++) {
      const lace = new THREE.Mesh(laceGeo, laceMat);
      lace.position.set(0, 0.005 + i * 0.03, 0.053 - i * 0.002);
      bootGroup.add(lace);
    }

    // Subtle metallic heel tab
    const heelStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.016, 0.14, 0.01)),
      trimMat,
    );
    heelStrip.position.set(0, 0.07, -0.054);
    bootGroup.add(heelStrip);
  };
  buildBootAssembly(1);
  buildBootAssembly(-1);

  // --- Drop-In GLTFLoader + AnimationMixer Support ---
  let externalModelRoot: THREE.Object3D | null = null;
  let externalMixer: THREE.AnimationMixer | null = null;
  const externalActions = new Map<string, THREE.AnimationAction>();
  let activeExternalClip = '';

  let initialized = false;
  const _footWorldL = new THREE.Vector3();
  const _footWorldR = new THREE.Vector3();
  const _rootInv = new THREE.Matrix4();

  // Helper for smooth exponential angle interpolation on bones
  const blendBoneRot = (bone: THREE.Bone, tx: number, ty: number, tz: number, alpha: number) => {
    bone.rotation.x += (tx - bone.rotation.x) * alpha;
    bone.rotation.y += (ty - bone.rotation.y) * alpha;
    bone.rotation.z += (tz - bone.rotation.z) * alpha;
  };

  const rig: ArticulatedBoxerRig = {
    root,
    bodyPivot,
    skeleton,
    contactShadow,
    skinMat,
    trunksMat,
    trimMat,
    gloveMat,
    gloveAccentMat,
    currentFighterId: fighterId,
    currentGloveId: gloveId,
    walkPhase: 0,
    isExternalModel: false,

    async loadExternalGlb(url: string): Promise<boolean> {
      try {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        if (externalModelRoot) {
          bodyPivot.remove(externalModelRoot);
          externalMixer?.stopAllAction();
          externalActions.clear();
        }
        externalModelRoot = gltf.scene;
        // Auto-normalize height to ~1.82m and ground feet at y = 0
        const box = new THREE.Box3().setFromObject(externalModelRoot);
        const size = box.getSize(new THREE.Vector3());
        if (size.y > 0.01) {
          const s = 1.82 / size.y;
          externalModelRoot.scale.setScalar(s);
          box.setFromObject(externalModelRoot);
          externalModelRoot.position.y -= box.min.y;
        }
        externalModelRoot.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = castShadow;
            m.receiveShadow = true;
          }
        });
        if (gltf.animations.length > 0) {
          externalMixer = new THREE.AnimationMixer(externalModelRoot);
          for (const clip of gltf.animations) {
            externalActions.set(clip.name.toLowerCase(), externalMixer.clipAction(clip));
          }
        }
        proceduralGroup.visible = false;
        bodyPivot.add(externalModelRoot);
        this.isExternalModel = true;
        return true;
      } catch {
        // Keep sculpted SkinnedMesh rig active as guaranteed fallback
        proceduralGroup.visible = true;
        this.isExternalModel = false;
        return false;
      }
    },

    applyAppearance(nextFighterId: FighterId, nextGloveId: string) {
      if (this.currentFighterId !== nextFighterId) {
        const nextArch = getFighterById(nextFighterId);
        this.currentFighterId = nextFighterId;
        this.root.scale.set(
          nextArch.shoulderScale,
          nextArch.heightScale,
          nextArch.shoulderScale,
        );
        skinAlbedoPair.dispose();
        skinAlbedoPair = createFighterSkinAlbedo(nextArch.skinTone, maxAnisotropy);
        this.skinMat.map = skinAlbedoPair.albedo;
        this.skinMat.needsUpdate = true;

        this.trunksMat.color.set(nextArch.trunksPrimary);
        this.trimMat.color.set(nextArch.trunksTrim);
        this.trimMat.emissive.set(nextArch.trunksTrim);
        hairMat.color.set(nextArch.hairColor);
        bootMat.color.set(nextArch.bootsColor);
        lipMat.color
          .set(nextArch.skinTone)
          .multiplyScalar(0.74)
          .lerp(new THREE.Color(0x9a4c4c), 0.3);
        applyHairStyle(nextFighterId);
      }
      if (this.currentGloveId !== nextGloveId) {
        const nextCos = getCosmeticById(nextGloveId);
        this.currentGloveId = nextGloveId;
        this.gloveMat.color.set(nextCos.primaryHex);
        this.gloveAccentMat.color.set(nextCos.accentHex);
      }
    },

    updateFromState(state: FighterRuntimeSnapshot, dt: number, elapsedSec: number) {
      this.applyAppearance(state.fighterId, state.gloveId);

      // Snap cleanly on frame 0 so fighters never drift in from an unposed T-pose
      const posBlend = initialized ? 1 - Math.exp(-18 * dt) : 1;
      this.root.position.x += (state.x - this.root.position.x) * posBlend;
      this.root.position.z += (state.z - this.root.position.z) * posBlend;
      this.root.rotation.y = initialized
        ? lerpAngle(this.root.rotation.y, state.yaw, posBlend)
        : state.yaw;

      // Subtle warm physiological impact flash on confirmed damage
      if (state.hitFlash > 0.02) {
        this.skinMat.emissive.setHex(0xffd7b0);
        this.skinMat.emissiveIntensity = state.hitFlash * 0.42;
      } else {
        this.skinMat.emissiveIntensity = 0;
      }

      // If external rigged GLB is mounted, drive its AnimationMixer cleanly
      if (this.isExternalModel && externalMixer) {
        const desiredClip =
          state.activePunch && (state.action === 'windup' || state.action === 'active')
            ? state.activePunch
            : state.action;
        if (desiredClip !== activeExternalClip) {
          const nextAction =
            externalActions.get(desiredClip) ??
            externalActions.get('idle') ??
            externalActions.values().next().value;
          if (nextAction) {
            externalActions.forEach((a) => {
              if (a !== nextAction) a.fadeOut(0.14);
            });
            nextAction.reset().fadeIn(0.12).play();
            activeExternalClip = desiredClip;
          }
        }
        externalMixer.update(dt);
        initialized = true;
        return;
      }

      const arch = getFighterById(state.fighterId);
      // Orthodox (+1): Left lead / Right power; Southpaw (-1): Right lead / Left power
      const stanceSign = arch.stance === 'Southpaw' ? -1 : 1;

      const speed = Math.hypot(state.vx, state.vz);
      this.walkPhase += speed * dt * 4.6;

      // Rhythmic athletic boxing bounce & breathing
      const breathe = Math.sin(elapsedSec * 4.4 + state.slot * 1.5);
      const bob = breathe * 0.018;
      const moveRatio = Math.min(1, speed / 2.2);

      // Default target bone rotations (coordinated Orthodox / Southpaw high-guard fighting stance)
      let pivotRotX = 0;
      let pivotRotZ = 0;
      let hipsY = 0.945 + bob - moveRatio * 0.025;
      let hipsRotX = 0.05;
      let hipsRotY = 0.34 * stanceSign;
      let hipsRotZ = 0;

      let spineRotX = 0.07;
      let spineRotY = 0.08 * stanceSign;
      let spineRotZ = 0;

      let chestRotX = 0.06 + breathe * 0.015;
      let chestRotY = 0.09 * stanceSign;
      let chestRotZ = 0;

      // Chin tucked down, eyes locked onto opponent
      let neckRotX = 0.08;
      let neckRotY = -0.22 * stanceSign;
      let headRotX = -0.05;
      let headRotY = -0.26 * stanceSign;

      // High athletic boxing guard: lead hand slightly extended, rear hand protecting cheek/chin
      const leadIsLeft = stanceSign === 1;
      let lClavY = 0.08;
      let lClavZ = 0.04;
      let rClavY = -0.08;
      let rClavZ = -0.04;

      let lShX = leadIsLeft ? -1.06 : -1.02;
      let lShY = leadIsLeft ? 0.24 : 0.34;
      let lShZ = leadIsLeft ? -0.18 : -0.28;
      let lElX = leadIsLeft ? -1.78 : -2.02;
      let lWrY = 0.2;

      let rShX = leadIsLeft ? -1.02 : -1.06;
      let rShY = leadIsLeft ? -0.34 : -0.24;
      let rShZ = leadIsLeft ? 0.28 : 0.18;
      let rElX = leadIsLeft ? -2.02 : -1.78;
      let rWrY = -0.2;

      // Grounded athletic staggered boxing footwork (synced to distance traveled to prevent skating)
      const strideWave = Math.sin(this.walkPhase) * moveRatio * 0.34;
      const strideLiftL = Math.max(0, Math.cos(this.walkPhase)) * moveRatio * 0.16;
      const strideLiftR = Math.max(0, -Math.cos(this.walkPhase)) * moveRatio * 0.16;

      let lHipX = (leadIsLeft ? -0.22 : 0.18) + strideWave;
      let lHipZ = 0.07;
      let lKneeX = 0.28 + strideLiftL;
      let lAnkleX = -(lHipX + lKneeX) * 0.55;

      let rHipX = (leadIsLeft ? 0.18 : -0.22) - strideWave;
      let rHipZ = -0.07;
      let rKneeX = 0.28 + strideLiftR;
      let rAnkleX = -(rHipX + rKneeX) * 0.55;

      const p =
        state.actionDuration > 0
          ? Math.min(1, state.actionTimer / state.actionDuration)
          : 0;

      if (state.action === 'guard') {
        // Tight high-shell defensive guard
        hipsY = 0.895;
        hipsRotY = 0.14 * stanceSign;
        spineRotX = 0.16;
        chestRotX = 0.12;
        chestRotY = 0;
        neckRotX = 0.14;
        headRotX = 0.08;
        headRotY = -0.1 * stanceSign;

        lClavZ = 0.14;
        rClavZ = -0.14;
        lShX = -1.42;
        lShY = 0.42;
        lShZ = -0.36;
        lElX = -2.26;

        rShX = -1.42;
        rShY = -0.42;
        rShZ = 0.36;
        rElX = -2.26;

        lKneeX = 0.42;
        rKneeX = 0.42;
      } else if (state.action === 'dodge_l' || state.action === 'dodge_r') {
        const sign = state.action === 'dodge_l' ? 1 : -1;
        const arc = Math.sin(p * Math.PI);
        hipsY = 0.945 - arc * 0.17;
        hipsRotZ = sign * arc * 0.14;
        spineRotZ = sign * arc * 0.32;
        spineRotX = 0.2 * arc;
        chestRotY = -sign * arc * 0.38;
        headRotZ_fallback(bones[BONE.HEAD], -sign * arc * 0.15, initialized ? 1 - Math.exp(-20 * dt) : 1);
        lKneeX = 0.28 + arc * 0.42;
        rKneeX = 0.28 + arc * 0.42;
        // Keep gloves tight to temples during slip
        lShX = -1.32;
        lElX = -2.18;
        rShX = -1.32;
        rElX = -2.18;
      } else if (
        (state.action === 'windup' ||
          state.action === 'active' ||
          state.action === 'recovery') &&
        state.activePunch
      ) {
        const ext =
          state.action === 'windup'
            ? -0.32 * p
            : state.action === 'active'
              ? 1.0
              : Math.max(0, 1.0 - p);
        const snap = Math.max(0, ext);

        switch (state.activePunch) {
          case 'jab': {
            // Crisp straight left jab with shoulder turn & pronated glove snap
            hipsRotY = 0.26 - ext * 0.32;
            spineRotY = -ext * 0.22;
            chestRotY = -ext * 0.34;
            chestRotX = 0.1 + snap * 0.1;
            headRotY = -hipsRotY - spineRotY - chestRotY;
            lClavY = 0.24 * snap;
            lShX = -1.04 - ext * 0.56;
            lShY = 0.2 - ext * 0.28;
            lShZ = -0.18 + ext * 0.16;
            lElX = -1.8 + ext * 1.66;
            lWrY = 0.2 + snap * 0.85;
            // Rear right hand stays glued defensively to chin
            rShX = -1.32;
            rShY = -0.44;
            rShZ = 0.35;
            rElX = -2.22;
            break;
          }
          case 'cross': {
            // Explosive right cross driven by hip pivot & rear foot drive
            hipsY = 0.925;
            hipsRotY = 0.22 + ext * 0.54;
            spineRotY = ext * 0.28;
            chestRotY = ext * 0.42;
            chestRotX = 0.12 + snap * 0.14;
            headRotY = -(hipsRotY + spineRotY + chestRotY) * 0.85;
            rClavY = -0.28 * snap;
            rShX = -0.98 - ext * 0.64;
            rShY = -0.24 + ext * 0.3;
            rShZ = 0.22 - ext * 0.18;
            rElX = -1.94 + ext * 1.82;
            rWrY = -0.2 - snap * 0.9;
            // Rear heel pivot & forward knee drive
            rHipX = 0.28 + snap * 0.18;
            lKneeX = 0.36 + snap * 0.14;
            // Lead left hand returns tightly to cheek guard
            lShX = -1.36;
            lShY = 0.44;
            lShZ = -0.34;
            lElX = -2.24;
            break;
          }
          case 'hook_l': {
            // Compact left hook: torso winds right then whips explosively across
            hipsY = 0.915;
            hipsRotY = -0.24 + ext * 0.72;
            spineRotY = -0.14 + ext * 0.34;
            chestRotY = -0.18 + ext * 0.46;
            chestRotZ = -snap * 0.14;
            headRotY = -(hipsRotY + spineRotY + chestRotY) * 0.8;
            lClavZ = 0.18;
            lShX = -1.48;
            lShY = -0.62 + ext * 1.48;
            lShZ = 0.72 - ext * 0.36;
            lElX = -1.52;
            rShX = -1.36;
            rShY = -0.45;
            rElX = -2.24;
            break;
          }
          case 'hook_r': {
            // Heavy right hook with opposite hip torque
            hipsY = 0.915;
            hipsRotY = 0.38 - ext * 0.84;
            spineRotY = 0.18 - ext * 0.38;
            chestRotY = 0.22 - ext * 0.48;
            chestRotZ = snap * 0.14;
            headRotY = -(hipsRotY + spineRotY + chestRotY) * 0.8;
            rClavZ = -0.18;
            rShX = -1.48;
            rShY = 0.62 - ext * 1.48;
            rShZ = -0.72 + ext * 0.36;
            rElX = -1.52;
            lShX = -1.36;
            lShY = 0.45;
            lElX = -2.24;
            break;
          }
          case 'uppercut': {
            // Deep knee dip on windup -> explosive upward thoracic extension
            const dip = state.action === 'windup' ? p : 0;
            hipsY = 0.945 - dip * 0.17 + (state.action === 'active' ? 0.06 : 0);
            hipsRotY = 0.32 - ext * 0.44;
            spineRotX = dip * 0.26 - snap * 0.14;
            chestRotX = dip * 0.16 - snap * 0.12;
            chestRotY = 0.16 - ext * 0.36;
            rShX = state.action === 'windup' ? -0.22 : -1.92 * snap - 0.38;
            rShY = -0.12 + snap * 0.28;
            rShZ = 0.18;
            rElX = -1.48;
            lKneeX = 0.28 + dip * 0.36;
            rKneeX = 0.28 + dip * 0.36;
            lShX = -1.36;
            lElX = -2.22;
            break;
          }
        }
      } else if (state.action === 'hitstun') {
        const recoil = Math.sin(p * Math.PI);
        hipsY = 0.92;
        spineRotX = -0.22 * recoil;
        chestRotX = -0.24 * recoil;
        neckRotX = -0.26 * recoil;
        headRotX = -0.34 * recoil;
        headRotY = 0.22 * recoil * stanceSign;
        lShX = -0.68;
        rShX = -0.68;
        lShZ = -0.34;
        rShZ = 0.34;
        lElX = -1.22;
        rElX = -1.22;
      } else if (state.action === 'knockdown') {
        // Staggered skeletal drop -> canvas lie -> athletic push-up recovery
        const fallT = Math.min(1, p * 3.4);
        const riseT = p > 0.7 ? (p - 0.7) / 0.3 : 0;
        const downFactor = fallT * (1 - riseT);
        pivotRotX = -1.48 * downFactor;
        hipsY = 0.945 - 0.72 * downFactor;
        spineRotX = -0.18 * downFactor;
        headRotX = -0.28 * downFactor;
        lShX = -0.45 - riseT * 0.65;
        rShX = -0.45 - riseT * 0.65;
        lShZ = -0.42 * downFactor;
        rShZ = 0.42 * downFactor;
        lElX = -0.55 - riseT * 0.8;
        rElX = -0.55 - riseT * 0.8;
        lHipX = -0.25 * downFactor;
        rHipX = 0.15 * downFactor;
        lKneeX = 0.55 * downFactor;
        rKneeX = 0.35 * downFactor;
      } else if (state.action === 'ko') {
        pivotRotX = -1.53;
        pivotRotZ = 0.14 * stanceSign;
        hipsY = 0.20;
        spineRotX = -0.12;
        headRotX = -0.25;
        headRotY = 0.35 * stanceSign;
        lShX = -0.22;
        lShZ = 0.68;
        rShX = -0.18;
        rShZ = -0.64;
        lElX = -0.35;
        rElX = -0.28;
        lHipX = -0.12;
        rHipX = 0.18;
        lKneeX = 0.28;
        rKneeX = 0.14;
      } else if (state.action === 'victory') {
        const saluteWave = Math.sin(elapsedSec * 5.6) * 0.11;
        hipsY = 0.96 + Math.abs(Math.sin(elapsedSec * 3.8)) * 0.04;
        hipsRotY = 0;
        spineRotX = -0.06;
        chestRotX = -0.08;
        chestRotY = 0;
        neckRotY = 0;
        headRotX = -0.14;
        headRotY = 0;
        lClavZ = 0.25;
        rClavZ = -0.25;
        lShX = -2.82 + saluteWave;
        lShZ = 0.36;
        lElX = -0.38;
        rShX = -2.82 - saluteWave;
        rShZ = -0.36;
        rElX = -0.38;
        lHipX = -0.08;
        rHipX = 0.08;
        lKneeX = 0.16;
        rKneeX = 0.16;
      }

      const animBlend = initialized ? 1 - Math.exp(-22 * dt) : 1;
      initialized = true;

      this.bodyPivot.rotation.x += (pivotRotX - this.bodyPivot.rotation.x) * animBlend;
      this.bodyPivot.rotation.z += (pivotRotZ - this.bodyPivot.rotation.z) * animBlend;

      bones[BONE.HIPS].position.y += (hipsY - bones[BONE.HIPS].position.y) * animBlend;
      blendBoneRot(bones[BONE.HIPS], hipsRotX, hipsRotY, hipsRotZ, animBlend);
      blendBoneRot(bones[BONE.SPINE], spineRotX, spineRotY, spineRotZ, animBlend);
      blendBoneRot(bones[BONE.CHEST], chestRotX, chestRotY, chestRotZ, animBlend);
      blendBoneRot(bones[BONE.NECK], neckRotX, neckRotY, 0, animBlend);
      blendBoneRot(bones[BONE.HEAD], headRotX, headRotY, state.action === 'dodge_l' || state.action === 'dodge_r' ? bones[BONE.HEAD].rotation.z : 0, animBlend);

      blendBoneRot(bones[BONE.L_CLAVICLE], 0, lClavY, lClavZ, animBlend);
      blendBoneRot(bones[BONE.L_SHOULDER], lShX, lShY, lShZ, animBlend);
      blendBoneRot(bones[BONE.L_ELBOW], lElX, 0, 0, animBlend);
      blendBoneRot(bones[BONE.L_WRIST], 0, lWrY, 0, animBlend);

      blendBoneRot(bones[BONE.R_CLAVICLE], 0, rClavY, rClavZ, animBlend);
      blendBoneRot(bones[BONE.R_SHOULDER], rShX, rShY, rShZ, animBlend);
      blendBoneRot(bones[BONE.R_ELBOW], rElX, 0, 0, animBlend);
      blendBoneRot(bones[BONE.R_WRIST], 0, rWrY, 0, animBlend);

      blendBoneRot(bones[BONE.L_HIP], lHipX, 0, lHipZ, animBlend);
      blendBoneRot(bones[BONE.L_KNEE], lKneeX, 0, 0, animBlend);
      blendBoneRot(bones[BONE.L_ANKLE], lAnkleX, 0, 0, animBlend);

      blendBoneRot(bones[BONE.R_HIP], rHipX, 0, rHipZ, animBlend);
      blendBoneRot(bones[BONE.R_KNEE], rKneeX, 0, 0, animBlend);
      blendBoneRot(bones[BONE.R_ANKLE], rAnkleX, 0, 0, animBlend);

      // Keep grounded boot contact shadows anchored directly beneath each live ankle
      this.root.updateMatrixWorld(true);
      _rootInv.copy(this.root.matrixWorld).invert();
      bones[BONE.L_ANKLE].getWorldPosition(_footWorldL).applyMatrix4(_rootInv);
      bones[BONE.R_ANKLE].getWorldPosition(_footWorldR).applyMatrix4(_rootInv);
      leftFootShadow.position.set(_footWorldL.x, 0.014, _footWorldL.z + 0.04);
      rightFootShadow.position.set(_footWorldR.x, 0.014, _footWorldR.z + 0.04);

      const isDown = state.action === 'ko' || state.action === 'knockdown';
      const shadowScale = isDown ? 1.52 : 1.0;
      this.contactShadow.scale.set(shadowScale, shadowScale, 1);
      leftFootShadow.visible = !isDown;
      rightFootShadow.visible = !isDown;
    },

    updateVictoryCutscene(
      frame: VictoryCutsceneFrame,
      isWinner: boolean,
      state: FighterRuntimeSnapshot,
      dt: number,
    ) {
      this.applyAppearance(state.fighterId, state.gloveId);
      this.skinMat.emissiveIntensity = 0;

      // True slow-motion interpolation rate driven by the cutscene director's timeScale
      const slowDt = Math.max(0.0005, dt * frame.timeScale);
      const blend = 1 - Math.exp(-11.5 * slowDt);

      if (!isWinner) {
        // Defeated opponent remains gracefully subdued in the background corner
        const targetX = state.slot === 1 ? -2.25 : 2.25;
        const targetZ = -1.65;
        this.root.position.x += (targetX - this.root.position.x) * (1 - Math.exp(-3.5 * dt));
        this.root.position.z += (targetZ - this.root.position.z) * (1 - Math.exp(-3.5 * dt));
        this.root.rotation.y = lerpAngle(this.root.rotation.y, 0, 1 - Math.exp(-3 * dt));

        if (frame.winReason === 'ko' || frame.winReason === 'tko') {
          this.bodyPivot.rotation.x += (-1.46 - this.bodyPivot.rotation.x) * blend;
          bones[BONE.HIPS].position.y += (0.28 - bones[BONE.HIPS].position.y) * blend;
          blendBoneRot(bones[BONE.L_SHOULDER], -0.22, 0, 0.58, blend);
          blendBoneRot(bones[BONE.R_SHOULDER], -0.22, 0, -0.58, blend);
          blendBoneRot(bones[BONE.L_ELBOW], -0.35, 0, 0, blend);
          blendBoneRot(bones[BONE.R_ELBOW], -0.35, 0, 0, blend);
          blendBoneRot(bones[BONE.L_HIP], 0.06, 0, 0.14, blend);
          blendBoneRot(bones[BONE.R_HIP], 0.04, 0, -0.14, blend);
          blendBoneRot(bones[BONE.L_KNEE], 0.12, 0, 0, blend);
          blendBoneRot(bones[BONE.R_KNEE], 0.08, 0, 0, blend);
        } else {
          // Decision loss: standing fatigued with dropped shoulders and bowed head
          this.bodyPivot.rotation.x += (0 - this.bodyPivot.rotation.x) * blend;
          bones[BONE.HIPS].position.y += (0.92 - bones[BONE.HIPS].position.y) * blend;
          blendBoneRot(bones[BONE.SPINE], 0.16, 0, 0, blend);
          blendBoneRot(bones[BONE.CHEST], 0.12, 0, 0, blend);
          blendBoneRot(bones[BONE.HEAD], 0.34, 0, 0, blend);
          blendBoneRot(bones[BONE.L_SHOULDER], -0.18, 0, -0.1, blend);
          blendBoneRot(bones[BONE.R_SHOULDER], -0.18, 0, 0.1, blend);
          blendBoneRot(bones[BONE.L_ELBOW], -0.65, 0, 0, blend);
          blendBoneRot(bones[BONE.R_ELBOW], -0.65, 0, 0, blend);
        }
        return;
      }

      // Winning champion moves smoothly toward center championship spotlight facing broadcast camera (+Z)
      const moveBlend = 1 - Math.exp(-3.2 * dt);
      this.root.position.x += (0 - this.root.position.x) * moveBlend;
      this.root.position.z += (0.15 - this.root.position.z) * moveBlend;
      this.root.rotation.y = lerpAngle(this.root.rotation.y, 0, 1 - Math.exp(-5.0 * dt));

      this.bodyPivot.rotation.x += (0 - this.bodyPivot.rotation.x) * blend;
      this.bodyPivot.rotation.z += (0 - this.bodyPivot.rotation.z) * blend;

      const bp = frame.beatProgress;
      const slowBreath = Math.sin(frame.elapsedSec * 2.4) * 0.016;

      let hipsY = 0.955 + slowBreath;
      let hipsRotY = 0;
      let spineRotX = -0.04;
      let chestRotX = -0.06;
      let chestRotY = 0;
      let headRotX = -0.08;
      let headRotY = 0;

      let lClavZ = 0.22;
      let rClavZ = -0.22;
      let lShX = -2.25;
      let lShY = 0.12;
      let lShZ = 0.36;
      let lElX = -0.58;

      let rShX = -2.25;
      let rShY = -0.12;
      let rShZ = -0.36;
      let rElX = -0.58;

      let lHipX = -0.09;
      let lHipZ = 0.08;
      let lKneeX = 0.16;
      let rHipX = 0.07;
      let rHipZ = -0.08;
      let rKneeX = 0.16;

      if (frame.beat === 'slowmo_reaction') {
        // Beat 1: Explosive slow-motion triumph roar — natural clavicle+shoulder elevation with bent victorious elbows
        const surge = Math.sin(Math.min(1, bp * 1.2) * Math.PI * 0.5);
        hipsY = 0.96 + surge * 0.03;
        spineRotX = -0.09 * surge;
        chestRotX = -0.12 * surge;
        headRotX = -0.22 * surge;
        lClavZ = 0.36 * surge;
        rClavZ = -0.36 * surge;
        lShX = -1.15 - surge * 1.18;
        lShY = 0.18 * surge;
        lShZ = 0.42 + surge * 0.12;
        lElX = -1.35 + surge * 0.72;
        rShX = -1.15 - surge * 1.18;
        rShY = -0.18 * surge;
        rShZ = -0.42 - surge * 0.12;
        rElX = -1.35 + surge * 0.72;
      } else if (frame.beat === 'belt_presentation') {
        // Beat 2: Champion stands tall receiving championship belt with hands poised cleanly beside the gold side plates
        const receive = Math.min(1, bp * 1.4);
        hipsY = 0.95;
        spineRotX = 0.03;
        chestRotX = 0.02;
        headRotX = 0.1 * (1 - bp * 0.65);
        lClavZ = 0.05;
        rClavZ = -0.05;
        lShX = -0.34 - receive * 0.14;
        lShY = 0.24;
        lShZ = 0.14;
        lElX = -0.92;
        rShX = -0.34 - receive * 0.14;
        rShY = -0.24;
        rShZ = -0.14;
        rElX = -0.92;
        lHipX = -0.05;
        rHipX = 0.05;
        lKneeX = 0.12;
        rKneeX = 0.12;
      } else if (frame.beat === 'belt_hoist') {
        // Beat 3: Iconic slow-motion two-handed overhead championship belt hoist!
        const lift = Math.min(1, bp * 1.85);
        const smoothLift = lift * lift * (3 - 2 * lift);
        const holdWave = Math.sin(bp * Math.PI * 2) * 0.03;
        hipsY = 0.945 - (1 - smoothLift) * 0.06 + smoothLift * 0.035;
        spineRotX = -0.08 * smoothLift;
        chestRotX = -0.1 * smoothLift;
        headRotX = -0.2 * smoothLift;
        lClavZ = 0.38 * smoothLift;
        rClavZ = -0.38 * smoothLift;

        // Share elevation cleanly across clavicle + shoulder so deltoids stay muscular and rounded
        lShX = -0.62 - smoothLift * 1.82 + holdWave;
        lShY = 0.16;
        lShZ = 0.34;
        lElX = -1.08 + smoothLift * 0.68;

        rShX = -0.62 - smoothLift * 1.82 - holdWave;
        rShY = -0.16;
        rShZ = -0.34;
        rElX = -1.08 + smoothLift * 0.68;

        lKneeX = 0.26 - smoothLift * 0.14;
        rKneeX = 0.26 - smoothLift * 0.14;
      } else {
        // Beat 4: Signature champion hero pose — belt buckled cleanly around waist, right fist raised high, left hand resting beside hip plate
        hipsY = 0.96 + slowBreath;
        hipsRotY = 0.12;
        spineRotX = -0.04;
        chestRotX = -0.05;
        chestRotY = -0.07;
        headRotX = -0.07;
        headRotY = -0.05;

        // Left hand poised proudly near the side gold plate without blocking center medallion
        lClavZ = 0.04;
        lShX = -0.34;
        lShY = 0.2;
        lShZ = 0.16;
        lElX = -1.02;

        // Right fist raised skyward in classic PPV victory salute (natural clavicle+shoulder blend)
        rClavZ = -0.38;
        rShX = -2.36;
        rShY = -0.14;
        rShZ = -0.34;
        rElX = -0.44;

        lHipX = -0.1;
        rHipX = 0.08;
        lKneeX = 0.15;
        rKneeX = 0.15;
      }

      bones[BONE.HIPS].position.y += (hipsY - bones[BONE.HIPS].position.y) * blend;
      blendBoneRot(bones[BONE.HIPS], 0, hipsRotY, 0, blend);
      blendBoneRot(bones[BONE.SPINE], spineRotX, 0, 0, blend);
      blendBoneRot(bones[BONE.CHEST], chestRotX, chestRotY, 0, blend);
      blendBoneRot(bones[BONE.NECK], headRotX * 0.4, headRotY * 0.4, 0, blend);
      blendBoneRot(bones[BONE.HEAD], headRotX, headRotY, 0, blend);

      blendBoneRot(bones[BONE.L_CLAVICLE], 0, 0, lClavZ, blend);
      blendBoneRot(bones[BONE.L_SHOULDER], lShX, lShY, lShZ, blend);
      blendBoneRot(bones[BONE.L_ELBOW], lElX, 0, 0, blend);
      blendBoneRot(bones[BONE.L_WRIST], 0, 0, 0, blend);

      blendBoneRot(bones[BONE.R_CLAVICLE], 0, 0, rClavZ, blend);
      blendBoneRot(bones[BONE.R_SHOULDER], rShX, rShY, rShZ, blend);
      blendBoneRot(bones[BONE.R_ELBOW], rElX, 0, 0, blend);
      blendBoneRot(bones[BONE.R_WRIST], 0, 0, 0, blend);

      blendBoneRot(bones[BONE.L_HIP], lHipX, 0, lHipZ, blend);
      blendBoneRot(bones[BONE.L_KNEE], lKneeX, 0, 0, blend);
      blendBoneRot(bones[BONE.L_ANKLE], -(lHipX + lKneeX) * 0.5, 0, 0, blend);

      blendBoneRot(bones[BONE.R_HIP], rHipX, 0, rHipZ, blend);
      blendBoneRot(bones[BONE.R_KNEE], rKneeX, 0, 0, blend);
      blendBoneRot(bones[BONE.R_ANKLE], -(rHipX + rKneeX) * 0.5, 0, 0, blend);

      // Keep grounded foot contact shadows aligned cleanly beneath champion's boots
      this.root.updateMatrixWorld(true);
      _rootInv.copy(this.root.matrixWorld).invert();
      bones[BONE.L_ANKLE].getWorldPosition(_footWorldL).applyMatrix4(_rootInv);
      bones[BONE.R_ANKLE].getWorldPosition(_footWorldR).applyMatrix4(_rootInv);
      leftFootShadow.position.set(_footWorldL.x, 0.014, _footWorldL.z + 0.04);
      rightFootShadow.position.set(_footWorldR.x, 0.014, _footWorldR.z + 0.04);
      this.contactShadow.scale.set(1.05, 1.05, 1);
      leftFootShadow.visible = true;
      rightFootShadow.visible = true;
    },

    getWaistWorldAnchor(posOut: THREE.Vector3, quatOut: THREE.Quaternion) {
      this.root.updateMatrixWorld(true);
      bones[BONE.HIPS].getWorldPosition(posOut);
      bones[BONE.HIPS].getWorldQuaternion(quatOut);
      // Offset gently to the front buckle surface of the championship waistband
      const forward = new THREE.Vector3(0, 0.065, 0.145).applyQuaternion(quatOut);
      posOut.add(forward);
    },

    getHandsMidpointWorldAnchor(posOut: THREE.Vector3, quatOut: THREE.Quaternion) {
      this.root.updateMatrixWorld(true);
      const lPos = new THREE.Vector3();
      const rPos = new THREE.Vector3();
      bones[BONE.L_WRIST].getWorldPosition(lPos);
      bones[BONE.R_WRIST].getWorldPosition(rPos);
      posOut.addVectors(lPos, rPos).multiplyScalar(0.5);
      // Lift slightly to sit cleanly between the raised gloved fists
      posOut.y += 0.11;
      this.root.getWorldQuaternion(quatOut);
    },

    dispose() {
      skinAlbedoPair.dispose();
      externalMixer?.stopAllAction();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };

  return rig;
}

function headRotZ_fallback(bone: THREE.Bone, targetZ: number, alpha: number) {
  bone.rotation.z += (targetZ - bone.rotation.z) * alpha;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}
