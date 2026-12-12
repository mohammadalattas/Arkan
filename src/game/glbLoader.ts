import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { auth } from '../firebase';
import {
  deleteCloudCharacterModel,
  fetchCloudCharacterModelBuffer,
  fetchCloudCharacterModelsMeta,
  MAX_GLB_CLOUD_BYTES,
  saveCloudCharacterModel,
} from '../services/firestoreService';
import { CharacterId } from './types';

export interface HumanoidBoneMap {
  hips?: THREE.Bone;
  spine?: THREE.Bone;
  chest?: THREE.Bone;
  neck?: THREE.Bone;
  head?: THREE.Bone;
  leftClavicle?: THREE.Bone;
  leftArm?: THREE.Bone;
  leftForeArm?: THREE.Bone;
  leftHand?: THREE.Bone;
  rightClavicle?: THREE.Bone;
  rightArm?: THREE.Bone;
  rightForeArm?: THREE.Bone;
  rightHand?: THREE.Bone;
  leftUpLeg?: THREE.Bone;
  leftLeg?: THREE.Bone;
  leftFoot?: THREE.Bone;
  rightUpLeg?: THREE.Bone;
  rightLeg?: THREE.Bone;
  rightFoot?: THREE.Bone;
}

export interface BoneRestInfo {
  bone: THREE.Bone;
  restLocalQuat: THREE.Quaternion;
  restLocalPos: THREE.Vector3;
  restCharQuat: THREE.Quaternion;
  restDirChar: THREE.Vector3;
  restToDownQuat: THREE.Quaternion;
  parentChain: THREE.Object3D[];
}

export interface HitFlashMatRecord {
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  baseEmissive: number;
  baseIntensity: number;
}

export interface LoadedGlbInstance {
  group: THREE.Group;
  bones: HumanoidBoneMap;
  boneRest: Map<THREE.Bone, BoneRestInfo>;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  hasSkeleton: boolean;
  mappedLimbCount: number;
  meshes: THREE.Mesh[];
  hitFlashMaterials: HitFlashMatRecord[];
  hipsRestY: number;
}

export interface GlbSlotMeta {
  characterId: CharacterId;
  fileName: string;
  sizeBytes: number;
  hasSkeleton: boolean;
  autoRigged?: boolean;
  boneCount: number;
  updatedAt: number;
  version: number;
  cloudSynced: boolean;
  flipped?: boolean;
}

interface CachedGlbEntry {
  template: THREE.Group;
  meta: GlbSlotMeta;
  buffer: ArrayBuffer;
}

interface StoredDbRecord {
  characterId: CharacterId;
  fileName: string;
  sizeBytes: number;
  updatedAt: number;
  buffer: ArrayBuffer;
  version?: number;
  cloudSynced?: boolean;
  flipped?: boolean;
}

const DB_NAME = 'arkan_glb_models_v1';
const STORE_NAME = 'models';

const loader = new GLTFLoader();
const draco = new DRACOLoader();
draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
loader.setDRACOLoader(draco);

const modelCache = new Map<CharacterId, CachedGlbEntry>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => fn());
}

export function subscribeGlbChanges(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'characterId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveBufferToDb(
  characterId: CharacterId,
  fileName: string,
  buffer: ArrayBuffer,
  version: number,
  cloudSynced: boolean,
  flipped?: boolean,
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      characterId,
      fileName,
      sizeBytes: buffer.byteLength,
      updatedAt: Date.now(),
      buffer,
      version,
      cloudSynced,
      flipped,
    } satisfies StoredDbRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteBufferFromDb(characterId: CharacterId): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(characterId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearAllBuffersFromDb(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadAllBuffersFromDb(): Promise<StoredDbRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StoredDbRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

const IGNORED_BONE_PREFIX_TOKENS = new Set([
  'mixamorig',
  'armature',
  'skeleton',
  'rootnode',
  'cc',
  'base',
  'j',
  'bip',
  'bip01',
  'bip001',
  'valvebiped',
  'rig',
  'def',
  'org',
  'mch',
  'sk',
  'mesh',
  'char',
  'character',
  'character1',
  'human',
  'avatar',
  'bone',
  'joint',
  'jnt',
  'ctrl',
]);

function tokenizeBoneName(name: string): string[] {
  return name
    .replace(/^mixamorig[\d_:]*/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isFingerOrToeOrFaceExtra(tokens: string[]): boolean {
  const joined = tokens.join('');
  return (
    tokens.some((t) =>
      [
        'thumb',
        'index',
        'middle',
        'ring',
        'pinky',
        'little',
        'finger',
        'toe',
        'toebase',
        'eye',
        'jaw',
        'tongue',
        'brow',
        'lip',
        'ear',
        'hair',
        'end',
        'twist',
      ].includes(t),
    ) ||
    joined.includes('headtop') ||
    joined.includes('twist')
  );
}

function detectSideAndCore(tokens: string[]): { side: 'left' | 'right' | null; core: string; numTag: string | null } {
  let side: 'left' | 'right' | null = null;
  let numTag: string | null = null;
  const remaining: string[] = [];

  for (const t of tokens) {
    if (!side && (t === 'left' || t === 'l' || t === 'lft')) {
      side = 'left';
      continue;
    }
    if (!side && (t === 'right' || t === 'r' || t === 'rgt')) {
      side = 'right';
      continue;
    }
    if (/^\d+$/.test(t)) {
      if (!numTag) numTag = t;
      continue;
    }
    if (IGNORED_BONE_PREFIX_TOKENS.has(t)) {
      continue;
    }
    remaining.push(t);
  }

  let core = remaining.join('');
  if (!side) {
    const mPrefix = core.match(
      /^([lr])(upperarm|lowerarm|forearm|uparm|arm|hand|wrist|upleg|lowerleg|upthigh|thigh|calf|shin|leg|foot|ankle|clavicle|shoulder|hip)$/,
    );
    if (mPrefix) {
      side = mPrefix[1] === 'l' ? 'left' : 'right';
      core = mPrefix[2];
    } else {
      const mSuffix = core.match(
        /^(upperarm|lowerarm|forearm|uparm|arm|hand|wrist|upleg|lowerleg|thigh|calf|shin|leg|foot|ankle|clavicle|shoulder|hip)([lr])$/,
      );
      if (mSuffix) {
        side = mSuffix[2] === 'l' ? 'left' : 'right';
        core = mSuffix[1];
      }
    }
  }

  return { side, core, numTag };
}

function collectAllBones(root: THREE.Object3D): THREE.Bone[] {
  const boneSet = new Set<THREE.Bone>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      boneSet.add(obj as THREE.Bone);
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      if (sm.skeleton?.bones) {
        for (const b of sm.skeleton.bones) {
          boneSet.add(b);
        }
      }
    }
  });
  return Array.from(boneSet);
}

function extractHumanoidBones(root: THREE.Object3D): {
  bones: HumanoidBoneMap;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  boneCount: number;
  mappedLimbCount: number;
} {
  const allBones = collectAllBones(root);
  const bones: HumanoidBoneMap = {};
  const restQuats = new Map<THREE.Bone, THREE.Quaternion>();

  for (const bone of allBones) {
    restQuats.set(bone, bone.quaternion.clone());
    const tokens = tokenizeBoneName(bone.name);
    if (isFingerOrToeOrFaceExtra(tokens)) continue;

    const { side, core, numTag } = detectSideAndCore(tokens);
    const spineIdx = numTag ? parseInt(numTag, 10) : 0;

    if (!side) {
      if (!bones.hips && (core === 'hips' || core === 'hip' || core === 'pelvis' || core === 'waist' || core === 'cog')) {
        bones.hips = bone;
      } else if (
        !bones.spine &&
        ((core === 'spine' && spineIdx <= 1) || core === 'abdomen')
      ) {
        bones.spine = bone;
      } else if (
        !bones.chest &&
        ((core === 'spine' && spineIdx >= 2) ||
          core === 'chest' ||
          core === 'upperchest' ||
          core === 'torso' ||
          core === 'thorax' ||
          core === 'ribcage')
      ) {
        bones.chest = bone;
      } else if (!bones.neck && core === 'neck') {
        bones.neck = bone;
      } else if (!bones.head && (core === 'head' || core === 'cranium')) {
        bones.head = bone;
      } else if (!bones.hips && core === 'root' && bone.children.some((c) => (c as THREE.Bone).isBone)) {
        bones.hips = bone;
      }
      continue;
    }

    if (core === 'clavicle' || core === 'collar' || core === 'shoulder') {
      if (side === 'left' && !bones.leftClavicle) bones.leftClavicle = bone;
      if (side === 'right' && !bones.rightClavicle) bones.rightClavicle = bone;
    } else if (core === 'forearm' || core === 'lowerarm' || core === 'lowarm' || core === 'elbow' || core === 'ulna' || core.includes('forearm') || core.includes('lowerarm')) {
      if (side === 'left' && !bones.leftForeArm) bones.leftForeArm = bone;
      if (side === 'right' && !bones.rightForeArm) bones.rightForeArm = bone;
    } else if (core === 'arm' || core === 'upperarm' || core === 'uparm' || core === 'bicep' || core === 'humerus' || core.includes('upperarm')) {
      if (side === 'left' && !bones.leftArm) bones.leftArm = bone;
      if (side === 'right' && !bones.rightArm) bones.rightArm = bone;
    } else if (core === 'hand' || core === 'wrist' || core === 'palm' || core === 'fist') {
      if (side === 'left' && !bones.leftHand) bones.leftHand = bone;
      if (side === 'right' && !bones.rightHand) bones.rightHand = bone;
    } else if (core === 'upleg' || core === 'upperleg' || core === 'thigh' || core === 'femur' || core === 'hip' || core.includes('upleg') || core.includes('upperleg') || core.includes('thigh')) {
      if (side === 'left' && !bones.leftUpLeg) bones.leftUpLeg = bone;
      if (side === 'right' && !bones.rightUpLeg) bones.rightUpLeg = bone;
    } else if (core === 'leg' || core === 'lowerleg' || core === 'lowleg' || core === 'calf' || core === 'shin' || core === 'knee' || core === 'tibia' || core.includes('lowerleg') || core.includes('calf') || core.includes('shin')) {
      if (side === 'left' && !bones.leftLeg) bones.leftLeg = bone;
      if (side === 'right' && !bones.rightLeg) bones.rightLeg = bone;
    } else if (core === 'foot' || core === 'ankle' || core === 'heel') {
      if (side === 'left' && !bones.leftFoot) bones.leftFoot = bone;
      if (side === 'right' && !bones.rightFoot) bones.rightFoot = bone;
    }
  }

  // Some rigs name the upper arm "Shoulder_L" without any separate UpperArm bone
  if (!bones.leftArm && bones.leftClavicle) {
    bones.leftArm = bones.leftClavicle;
    bones.leftClavicle = undefined;
  }
  if (!bones.rightArm && bones.rightClavicle) {
    bones.rightArm = bones.rightClavicle;
    bones.rightClavicle = undefined;
  }

  // Structural/geometric fallback for generic Blender/Meshy bone names (e.g. Bone.001..Bone.020)
  if (allBones.length >= 8) {
    inferMissingBonesFromGeometry(root, allBones, bones);
  }

  const limbSlots = [
    bones.hips,
    bones.spine,
    bones.chest,
    bones.head,
    bones.leftArm,
    bones.leftForeArm,
    bones.rightArm,
    bones.rightForeArm,
    bones.leftUpLeg,
    bones.leftLeg,
    bones.rightUpLeg,
    bones.rightLeg,
  ];
  const mappedLimbCount = limbSlots.filter(Boolean).length;

  return { bones, restQuats, boneCount: allBones.length, mappedLimbCount };
}

function inferMissingBonesFromGeometry(
  root: THREE.Object3D,
  allBones: THREE.Bone[],
  bones: HumanoidBoneMap,
): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const posMap = new Map<THREE.Bone, THREE.Vector3>();
  let minY = Infinity;
  let maxY = -Infinity;

  for (const b of allBones) {
    const wp = new THREE.Vector3();
    b.getWorldPosition(wp);
    wp.applyMatrix4(rootInv);
    posMap.set(b, wp);
    if (wp.y < minY) minY = wp.y;
    if (wp.y > maxY) maxY = wp.y;
  }

  const height = Math.max(0.5, maxY - minY);
  const isUsed = (b: THREE.Bone) => Object.values(bones).includes(b);

  const nonExtraBones = allBones.filter((b) => {
    const tokens = tokenizeBoneName(b.name);
    return !isFingerOrToeOrFaceExtra(tokens);
  });

  if (!bones.head) {
    const candidate = nonExtraBones
      .filter((b) => {
        const p = posMap.get(b)!;
        return Math.abs(p.x) < 0.14 && p.y > minY + height * 0.78 && !isUsed(b);
      })
      .sort((a, b) => posMap.get(b)!.y - posMap.get(a)!.y)[0];
    if (candidate) bones.head = candidate;
  }

  if (!bones.hips) {
    const candidate = nonExtraBones
      .filter((b) => {
        const p = posMap.get(b)!;
        return (
          Math.abs(p.x) < 0.14 &&
          p.y >= minY + height * 0.36 &&
          p.y <= minY + height * 0.62 &&
          !isUsed(b)
        );
      })
      .sort((a, b) => {
        const scoreA = a.children.length * 10 - Math.abs(posMap.get(a)!.y - (minY + height * 0.5));
        const scoreB = b.children.length * 10 - Math.abs(posMap.get(b)!.y - (minY + height * 0.5));
        return scoreB - scoreA;
      })[0];
    if (candidate) bones.hips = candidate;
  }

  const torsoStart = (bones.hips ? posMap.get(bones.hips)!.y : minY + height * 0.48) + 0.03;
  const torsoEnd = (bones.head ? posMap.get(bones.head)!.y : minY + height * 0.88) - 0.04;
  const torsoCandidates = nonExtraBones
    .filter((b) => {
      const p = posMap.get(b)!;
      return Math.abs(p.x) < 0.12 && p.y > torsoStart && p.y < torsoEnd && !isUsed(b);
    })
    .sort((a, b) => posMap.get(a)!.y - posMap.get(b)!.y);

  if (!bones.spine && torsoCandidates.length > 0) {
    bones.spine = torsoCandidates[0];
  }
  if (!bones.chest && torsoCandidates.length > 1) {
    bones.chest = torsoCandidates[torsoCandidates.length - 1];
  }

  // Arms by upper height + horizontal spread
  const assignArmSide = (isLeft: boolean) => {
    const candidates = nonExtraBones
      .filter((b) => {
        const p = posMap.get(b)!;
        const sideOk = isLeft ? p.x > 0.1 : p.x < -0.1;
        return sideOk && p.y > minY + height * 0.52 && !isUsed(b);
      })
      .sort((a, b) => Math.abs(posMap.get(a)!.x) - Math.abs(posMap.get(b)!.x));

    if (candidates.length === 0) return;
    if (isLeft) {
      if (!bones.leftArm && candidates.length >= 2) {
        bones.leftArm = candidates[0];
        bones.leftForeArm = bones.leftForeArm ?? candidates[1];
        if (candidates.length >= 3) bones.leftHand = bones.leftHand ?? candidates[2];
      } else if (!bones.leftForeArm && candidates.length >= 1) {
        bones.leftForeArm = candidates[0];
      }
    } else {
      if (!bones.rightArm && candidates.length >= 2) {
        bones.rightArm = candidates[0];
        bones.rightForeArm = bones.rightForeArm ?? candidates[1];
        if (candidates.length >= 3) bones.rightHand = bones.rightHand ?? candidates[2];
      } else if (!bones.rightForeArm && candidates.length >= 1) {
        bones.rightForeArm = candidates[0];
      }
    }
  };
  if (!bones.leftArm || !bones.leftForeArm) assignArmSide(true);
  if (!bones.rightArm || !bones.rightForeArm) assignArmSide(false);

  // Legs by lower height descending
  const assignLegSide = (isLeft: boolean) => {
    const candidates = nonExtraBones
      .filter((b) => {
        const p = posMap.get(b)!;
        const sideOk = isLeft ? p.x > 0.03 : p.x < -0.03;
        return sideOk && p.y <= minY + height * 0.56 && !isUsed(b);
      })
      .sort((a, b) => posMap.get(b)!.y - posMap.get(a)!.y);

    if (candidates.length === 0) return;
    if (isLeft) {
      if (!bones.leftUpLeg && candidates.length >= 1) bones.leftUpLeg = candidates[0];
      if (!bones.leftLeg && candidates.length >= 2) bones.leftLeg = candidates[1];
      if (!bones.leftFoot && candidates.length >= 3) bones.leftFoot = candidates[2];
    } else {
      if (!bones.rightUpLeg && candidates.length >= 1) bones.rightUpLeg = candidates[0];
      if (!bones.rightLeg && candidates.length >= 2) bones.rightLeg = candidates[1];
      if (!bones.rightFoot && candidates.length >= 3) bones.rightFoot = candidates[2];
    }
  };
  if (!bones.leftUpLeg || !bones.leftLeg) assignLegSide(true);
  if (!bones.rightUpLeg || !bones.rightLeg) assignLegSide(false);
}

function recenterSceneToWrapper(wrapper: THREE.Group, scene: THREE.Group): void {
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const center = new THREE.Vector3();
  box.getCenter(center);
  scene.position.x -= center.x;
  scene.position.y -= box.min.y;

  // Align Z around lower-body & pelvis core so raised-guard fists don't pull the spine backward
  const h = Math.max(0.2, box.max.y - box.min.y);
  const v = new THREE.Vector3();
  let coreZSum = 0;
  let coreZCount = 0;
  wrapper.updateMatrixWorld(true);
  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const m = obj as THREE.Mesh;
    const pos = m.geometry?.attributes?.position;
    if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 5000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const ny = (v.y - box.min.y) / h;
      if (ny >= 0.08 && ny <= 0.56 && Math.abs(v.x - center.x) < h * 0.14) {
        coreZSum += v.z;
        coreZCount++;
      }
    }
  });

  const targetCenterZ = coreZCount > 20 ? coreZSum / coreZCount : center.z;
  scene.position.z -= targetCenterZ;
  wrapper.updateMatrixWorld(true);
}

function normalizeModelOrientationAndBounds(wrapper: THREE.Group, scene: THREE.Group): void {
  wrapper.updateMatrixWorld(true);
  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      (obj as THREE.SkinnedMesh).skeleton?.update();
    }
  });

  // 1. If skeleton exists, check lateral arm alignment
  const { bones } = extractHumanoidBones(wrapper);
  const leftRef = bones.leftArm ?? bones.leftUpLeg;
  const rightRef = bones.rightArm ?? bones.rightUpLeg;

  if (leftRef && rightRef) {
    const lp = new THREE.Vector3();
    const rp = new THREE.Vector3();
    leftRef.getWorldPosition(lp);
    rightRef.getWorldPosition(rp);
    const dx = lp.x - rp.x;
    const dz = lp.z - rp.z;

    // Check if sideways (arms along Z instead of X)
    if (Math.abs(dz) > Math.abs(dx) + 0.08) {
      scene.rotation.y += dz > 0 ? Math.PI / 2 : -Math.PI / 2;
      wrapper.updateMatrixWorld(true);
    }
  }

  // 2. Check bounding box dimensions to ensure shoulders are along X (wider than Z)
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.z > size.x * 1.15) {
    scene.rotation.y += Math.PI / 2;
    wrapper.updateMatrixWorld(true);
  }

  // 3. Anatomical facing detection: Does the character face +Z (forward towards opponent) or -Z (backward)?
  // We evaluate 2 anatomical landmarks:
  // A) Feet: toes extend forward from shin/ankle (~0.12..0.18m) much more than heel extends backward (~0.04..0.06m)
  // B) Head/Face: nose/chin extends forward from neck center much more than the back of the skull
  const curBox = new THREE.Box3().setFromObject(scene);
  const h = Math.max(0.4, curBox.max.y - curBox.min.y);
  const minY = curBox.min.y;
  const v = new THREE.Vector3();

  let legZSum = 0;
  let legCount = 0;
  let minFootZ = Infinity;
  let maxFootZ = -Infinity;
  let footCount = 0;

  let neckZSum = 0;
  let neckCount = 0;
  let minHeadZ = Infinity;
  let maxHeadZ = -Infinity;
  let headCount = 0;

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const m = obj as THREE.Mesh;
    const pos = m.geometry?.attributes?.position;
    if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const ny = (v.y - minY) / h;
      const ax = Math.abs(v.x);

      // Lower leg: mid shin / calf (ny: 0.16 to 0.28, lateral ax: 0.04 to 0.22)
      if (ny >= 0.16 && ny <= 0.28 && ax > 0.04 && ax < 0.22) {
        legZSum += v.z;
        legCount++;
      }
      // Feet / shoes: near floor (ny: 0.01 to 0.07, lateral ax: 0.04 to 0.22)
      if (ny >= 0.01 && ny <= 0.07 && ax > 0.04 && ax < 0.22) {
        if (v.z < minFootZ) minFootZ = v.z;
        if (v.z > maxFootZ) maxFootZ = v.z;
        footCount++;
      }
      // Neck axis (ny: 0.78 to 0.83, near center ax < 0.075)
      if (ny >= 0.78 && ny <= 0.83 && ax < 0.075) {
        neckZSum += v.z;
        neckCount++;
      }
      // Head / Face (ny: 0.85 to 0.94, near center ax < 0.08)
      if (ny >= 0.85 && ny <= 0.94 && ax < 0.08) {
        if (v.z < minHeadZ) minHeadZ = v.z;
        if (v.z > maxHeadZ) maxHeadZ = v.z;
        headCount++;
      }
    }
  });

  const legZ = legCount > 10 ? legZSum / legCount : (curBox.min.z + curBox.max.z) * 0.5;
  const neckZ = neckCount > 10 ? neckZSum / neckCount : (curBox.min.z + curBox.max.z) * 0.5;

  let footScore = 0;
  if (footCount > 10 && Number.isFinite(minFootZ) && Number.isFinite(maxFootZ)) {
    const forwardFoot = maxFootZ - legZ;
    const backwardFoot = legZ - minFootZ;
    footScore = forwardFoot - backwardFoot; // Positive if toes point +Z, negative if toes point -Z
  }

  let headScore = 0;
  if (headCount > 10 && Number.isFinite(minHeadZ) && Number.isFinite(maxHeadZ)) {
    const forwardHead = maxHeadZ - neckZ;
    const backwardHead = neckZ - minHeadZ;
    headScore = forwardHead - backwardHead; // Positive if face points +Z, negative if face points -Z
  }

  const facingScore = footScore * 2.0 + headScore * 3.0;
  if (facingScore < -0.025) {
    // Character is facing backward (-Z) towards camera/wall, flip 180° so face and chest face forward (+Z)!
    scene.rotation.y += Math.PI;
    wrapper.updateMatrixWorld(true);
  }

  // Ensure double-sided materials so no faces are inverted or culled
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat) {
          mat.side = THREE.DoubleSide;
        }
      }
    }
  });

  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      (obj as THREE.SkinnedMesh).skeleton?.update();
    }
  });

  const finalBox = new THREE.Box3().setFromObject(scene);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  const targetHeight = 1.78;
  const scale = finalSize.y > 0.001 ? targetHeight / finalSize.y : 1;
  scene.scale.multiplyScalar(scale);
  recenterSceneToWrapper(wrapper, scene);
}

const _basisMat = new THREE.Matrix4();
const _basisX = new THREE.Vector3();
const _basisY = new THREE.Vector3();
const _basisZ = new THREE.Vector3();
const _fwdRef = new THREE.Vector3(0, 0, 1);
const _upRef = new THREE.Vector3(0, 1, 0);

function computeRestToDownQuat(
  boneDir: THREE.Vector3,
  hingeHint?: THREE.Vector3,
  isRightLimb: boolean = false,
): THREE.Quaternion {
  const u = boneDir.clone().normalize();
  _basisY.copy(u).negate();

  if (hingeHint && hingeHint.lengthSq() > 0.01) {
    _basisX.copy(hingeHint).normalize();
  } else if (Math.abs(u.z) < 0.94) {
    _basisX.crossVectors(_fwdRef, u).normalize();
    if (isRightLimb && _basisX.x > 0) _basisX.negate();
    if (!isRightLimb && _basisX.x < 0) _basisX.negate();
  } else {
    _basisX.crossVectors(_upRef, u).normalize();
    if (isRightLimb && _basisX.x > 0) _basisX.negate();
    if (!isRightLimb && _basisX.x < 0) _basisX.negate();
  }

  _basisZ.crossVectors(_basisX, _basisY);
  if (_basisZ.lengthSq() < 1e-5) {
    _basisX.crossVectors(_fwdRef, u).normalize();
    if (isRightLimb && _basisX.x > 0) _basisX.negate();
    if (!isRightLimb && _basisX.x < 0) _basisX.negate();
    _basisZ.crossVectors(_basisX, _basisY);
  }
  _basisZ.normalize();
  _basisX.crossVectors(_basisY, _basisZ).normalize();

  _basisMat.makeBasis(_basisX, _basisY, _basisZ);
  return new THREE.Quaternion().setFromRotationMatrix(_basisMat).invert();
}

function buildBoneRestTable(
  group: THREE.Group,
  bones: HumanoidBoneMap,
): Map<THREE.Bone, BoneRestInfo> {
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      (obj as THREE.SkinnedMesh).skeleton?.update();
    }
  });

  const boneRest = new Map<THREE.Bone, BoneRestInfo>();
  const wpA = new THREE.Vector3();
  const wpB = new THREE.Vector3();

  const registerBone = (
    bone: THREE.Bone | undefined,
    childHint: THREE.Bone | undefined,
    fallbackDir: THREE.Vector3,
    isRightLimb: boolean = false,
  ) => {
    if (!bone || boneRest.has(bone)) return;

    const restLocalQuat = bone.quaternion.clone();
    const restLocalPos = bone.position.clone();
    const restCharQuat = new THREE.Quaternion();
    bone.getWorldQuaternion(restCharQuat);

    const restDirChar = fallbackDir.clone().normalize();
    bone.getWorldPosition(wpA);

    if (childHint) {
      childHint.getWorldPosition(wpB);
      wpB.sub(wpA);
      if (wpB.lengthSq() > 0.0001) {
        restDirChar.copy(wpB).normalize();
      }
    } else if (bone.children.length > 0) {
      const avg = new THREE.Vector3();
      let count = 0;
      for (const ch of bone.children) {
        if ((ch as THREE.Bone).isBone) {
          ch.getWorldPosition(wpB);
          avg.add(wpB);
          count++;
        }
      }
      if (count > 0) {
        avg.divideScalar(count).sub(wpA);
        if (avg.lengthSq() > 0.0001) {
          restDirChar.copy(avg).normalize();
        }
      }
    }

    const parentChain: THREE.Object3D[] = [];
    let p: THREE.Object3D | null = bone.parent;
    while (p && p !== group) {
      parentChain.push(p);
      p = p.parent;
    }

    const restToDownQuat = computeRestToDownQuat(restDirChar, undefined, isRightLimb);

    boneRest.set(bone, {
      bone,
      restLocalQuat,
      restLocalPos,
      restCharQuat,
      restDirChar,
      restToDownQuat,
      parentChain,
    });
  };

  registerBone(bones.hips, bones.spine ?? bones.chest, new THREE.Vector3(0, 1, 0));
  registerBone(bones.spine, bones.chest ?? bones.neck ?? bones.head, new THREE.Vector3(0, 1, 0));
  registerBone(bones.chest, bones.neck ?? bones.head, new THREE.Vector3(0, 1, 0));
  registerBone(bones.neck, bones.head, new THREE.Vector3(0, 1, 0));
  registerBone(bones.head, undefined, new THREE.Vector3(0, 1, 0));

  registerBone(bones.leftClavicle, bones.leftArm, new THREE.Vector3(1, 0, 0), false);
  registerBone(bones.leftArm, bones.leftForeArm, new THREE.Vector3(1, -0.35, 0), false);
  registerBone(bones.leftForeArm, bones.leftHand, new THREE.Vector3(1, -0.35, 0), false);
  registerBone(bones.leftHand, undefined, new THREE.Vector3(1, -0.35, 0), false);

  registerBone(bones.rightClavicle, bones.rightArm, new THREE.Vector3(-1, 0, 0), true);
  registerBone(bones.rightArm, bones.rightForeArm, new THREE.Vector3(-1, -0.35, 0), true);
  registerBone(bones.rightForeArm, bones.rightHand, new THREE.Vector3(-1, -0.35, 0), true);
  registerBone(bones.rightHand, undefined, new THREE.Vector3(-1, -0.35, 0), true);

  registerBone(bones.leftUpLeg, bones.leftLeg, new THREE.Vector3(0, -1, 0), false);
  registerBone(bones.leftLeg, bones.leftFoot, new THREE.Vector3(0, -1, 0), false);
  registerBone(bones.leftFoot, undefined, new THREE.Vector3(0, 0, 1), false);

  registerBone(bones.rightUpLeg, bones.rightLeg, new THREE.Vector3(0, -1, 0), true);
  registerBone(bones.rightLeg, bones.rightFoot, new THREE.Vector3(0, -1, 0), true);
  registerBone(bones.rightFoot, undefined, new THREE.Vector3(0, 0, 1), true);

  // Derive fallback forearm / upperarm direction if leftForeArm had no child bones
  const ensureFollowParentDir = (child: THREE.Bone | undefined, parent: THREE.Bone | undefined) => {
    if (!child || !parent) return;
    const cInfo = boneRest.get(child);
    const pInfo = boneRest.get(parent);
    if (!cInfo || !pInfo) return;
    if (child.children.filter((x) => (x as THREE.Bone).isBone).length === 0) {
      cInfo.restDirChar.copy(pInfo.restDirChar);
      cInfo.restToDownQuat.copy(pInfo.restToDownQuat);
    }
  };
  ensureFollowParentDir(bones.leftForeArm, bones.leftArm);
  ensureFollowParentDir(bones.rightForeArm, bones.rightArm);
  ensureFollowParentDir(bones.leftHand, bones.leftForeArm);
  ensureFollowParentDir(bones.rightHand, bones.rightForeArm);

  // If an elbow or knee is visibly bent in the original stand (e.g., Hands-UP fighting guard),
  // align BOTH upper and lower segments to the exact bend-plane hinge normal so straightening
  // or bending never twists the forearm, wrist, or shin!
  const alignBentLimbHinge = (
    upper: THREE.Bone | undefined,
    lower: THREE.Bone | undefined,
    isKnee: boolean,
  ) => {
    if (!upper || !lower) return;
    const uInfo = boneRest.get(upper);
    const lInfo = boneRest.get(lower);
    if (!uInfo || !lInfo) return;
    const hinge = new THREE.Vector3();
    if (isKnee) {
      hinge.crossVectors(uInfo.restDirChar, lInfo.restDirChar);
    } else {
      hinge.crossVectors(lInfo.restDirChar, uInfo.restDirChar);
    }
    if (hinge.lengthSq() > 0.04) {
      const isRightLimb = upper.position.x < -0.01;
      if (isRightLimb) {
        if (hinge.x > 0) hinge.negate();
      } else {
        if (hinge.x < 0) hinge.negate();
      }
      hinge.normalize();
      uInfo.restToDownQuat.copy(computeRestToDownQuat(uInfo.restDirChar, hinge, isRightLimb));
      lInfo.restToDownQuat.copy(computeRestToDownQuat(lInfo.restDirChar, hinge, isRightLimb));
    }
  };
  alignBentLimbHinge(bones.leftArm, bones.leftForeArm, false);
  alignBentLimbHinge(bones.rightArm, bones.rightForeArm, false);
  alignBentLimbHinge(bones.leftUpLeg, bones.leftLeg, true);
  alignBentLimbHinge(bones.rightUpLeg, bones.rightLeg, true);

  return boneRest;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface SideArmFit {
  poseKind: 'wide' | 'guard_up' | 'down';
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
}

function closestPointOnSegment3D(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  maxT: number,
): { dist: number; t: number; rawT: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = Math.max(1e-6, abx * abx + aby * aby + abz * abz);
  const rawT = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
  const t = Math.max(0, Math.min(maxT, rawT));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const cz = az + t * abz;
  return {
    dist: Math.hypot(px - cx, py - cy, pz - cz),
    t,
    rawT,
  };
}

/**
 * Automatically builds a clean 17-bone anatomical humanoid skeleton from each character's
 * original stand (whether hands-down like Kenji/Kofi or raised guard-up like Viktor/Tariq)
 * and binds strictly bounded 2-segment 3D capsule vertex weights.
 */
function autoRigStaticHumanoidGlb(
  wrapper: THREE.Group,
  scene: THREE.Group,
  characterId?: CharacterId,
): boolean {
  wrapper.updateMatrixWorld(true);

  const meshItems: Array<{ mesh: THREE.Mesh; parent: THREE.Object3D }> = [];
  const staleBones: THREE.Bone[] = [];

  scene.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      staleBones.push(obj as THREE.Bone);
    } else if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (m.parent && m.geometry?.attributes?.position && m.geometry.attributes.position.count > 0) {
        meshItems.push({ mesh: m, parent: m.parent });
      }
    }
  });

  if (meshItems.length === 0) return false;

  for (const b of staleBones) {
    b.parent?.remove(b);
  }

  // 1. Sample character bounds & core torso/head/leg landmarks
  let minY = Infinity;
  let maxY = -Infinity;
  const v = new THREE.Vector3();

  for (const { mesh } of meshItems) {
    const pos = mesh.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 8000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
  }

  const h = Math.max(0.5, maxY - minY);
  const yNorm = (y: number) => (y - minY) / h;

  let waistCoreMaxX = 0;
  let chestCoreMaxX = 0;
  let legSumX = 0;
  let legCount = 0;
  let hipZSum = 0;
  let hipZCount = 0;
  let chestZSum = 0;
  let chestZCount = 0;
  let headZSum = 0;
  let headZCount = 0;
  let kneeZSum = 0;
  let kneeZCount = 0;
  let ankleZSum = 0;
  let ankleZCount = 0;
  let torsoFrontMaxZ = -Infinity;
  let headFrontMaxZ = -Infinity;

  // Measure central spine/leg Z centers and armpit/waist profile bins so hanging arms never inflate torso width
  const WAIST_BINS = 14;
  const CHEST_BINS = 16;
  const waistHist = new Int32Array(WAIST_BINS);
  const chestHist = new Int32Array(CHEST_BINS);

  for (const { mesh } of meshItems) {
    const pos = mesh.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 9000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const ny = yNorm(v.y);
      const ax = Math.abs(v.x);

      if (ny >= 0.56 && ny <= 0.65 && ax < 0.22) {
        const b = Math.min(WAIST_BINS - 1, Math.floor((ax / 0.22) * WAIST_BINS));
        waistHist[b]++;
      }
      if (ny >= 0.69 && ny <= 0.77 && ax < 0.24) {
        const b = Math.min(CHEST_BINS - 1, Math.floor((ax / 0.24) * CHEST_BINS));
        chestHist[b]++;
      }

      // Central chest & face front surface (strictly near centerline, away from raised fists)
      if (ny >= 0.62 && ny <= 0.75 && ax < 0.045 && v.z < 0.145 && v.z > torsoFrontMaxZ) {
        torsoFrontMaxZ = v.z;
      }
      if (ny >= 0.85 && ny <= 0.96 && ax < 0.045 && v.z < 0.155 && v.z > headFrontMaxZ) {
        headFrontMaxZ = v.z;
      }

      if (ny >= 0.16 && ny <= 0.4 && ax > 0.025 && ax < 0.22) {
        legSumX += ax;
        legCount++;
      }
      if (ny >= 0.49 && ny <= 0.56 && ax < 0.16) {
        hipZSum += v.z;
        hipZCount++;
      }
      if (ny >= 0.68 && ny <= 0.77 && ax < 0.13) {
        chestZSum += v.z;
        chestZCount++;
      }
      if (ny >= 0.86 && ny <= 0.96 && ax < 0.11) {
        headZSum += v.z;
        headZCount++;
      }
      if (ny >= 0.25 && ny <= 0.32 && ax > 0.03 && ax < 0.2) {
        kneeZSum += v.z;
        kneeZCount++;
      }
      if (ny >= 0.04 && ny <= 0.1 && ax > 0.03 && ax < 0.2) {
        ankleZSum += v.z;
        ankleZCount++;
      }
    }
  }

  // Find true waist & chest outer edge before any armpit gap or arm flare
  let waistPeak = 1;
  for (let b = 0; b < 8; b++) if (waistHist[b] > waistPeak) waistPeak = waistHist[b];
  for (let b = 7; b < WAIST_BINS; b++) {
    const binX = ((b + 0.5) / WAIST_BINS) * 0.22;
    if (waistHist[b] < waistPeak * 0.22) {
      waistCoreMaxX = binX;
      break;
    }
    waistCoreMaxX = binX;
  }

  let chestPeak = 1;
  for (let b = 0; b < 9; b++) if (chestHist[b] > chestPeak) chestPeak = chestHist[b];
  for (let b = 8; b < CHEST_BINS; b++) {
    const binX = ((b + 0.5) / CHEST_BINS) * 0.24;
    if (chestHist[b] < chestPeak * 0.24) {
      chestCoreMaxX = binX;
      break;
    }
    chestCoreMaxX = binX;
  }

  const waistHalfX = waistCoreMaxX > 0.08 ? Math.max(0.125, Math.min(0.172, waistCoreMaxX)) : 0.15;
  const chestHalfX =
    chestCoreMaxX > 0.1 ? Math.max(waistHalfX + 0.012, Math.min(0.195, chestCoreMaxX)) : 0.178;
  const hipX = legCount > 20 ? Math.max(0.085, Math.min(0.13, legSumX / legCount)) : 0.105;

  const hipZ = hipZCount > 10 ? Math.max(-0.1, Math.min(0.1, hipZSum / hipZCount)) : 0;
  const chestZ = chestZCount > 10 ? Math.max(-0.1, Math.min(0.1, chestZSum / chestZCount)) : 0;
  const headZ = headZCount > 10 ? Math.max(-0.12, Math.min(0.12, headZSum / headZCount)) : chestZ;
  const kneeZ = kneeZCount > 10 ? Math.max(-0.12, Math.min(0.12, kneeZSum / kneeZCount)) : hipZ;
  const ankleZ = ankleZCount > 10 ? Math.max(-0.12, Math.min(0.12, ankleZSum / ankleZCount)) : hipZ;

  const torsoFrontZ = Number.isFinite(torsoFrontMaxZ)
    ? Math.max(chestZ + 0.075, Math.min(chestZ + 0.13, torsoFrontMaxZ))
    : chestZ + 0.105;
  const headFrontZ = Number.isFinite(headFrontMaxZ)
    ? Math.max(headZ + 0.075, Math.min(headZ + 0.135, headFrontMaxZ))
    : headZ + 0.115;

  const hipY = minY + h * 0.525;
  const waistY = minY + h * 0.59;
  const chestY = minY + h * 0.72;
  const neckY = minY + h * 0.83;
  const headY = minY + h * 0.88;
  const kneeY = minY + h * 0.285;
  const ankleY = minY + h * 0.055;

  const preferHandsUp = characterId === 'western' || characterId === 'middle_eastern';
  const preferHandsDown = characterId === 'asian' || characterId === 'african';

  // 2. Fit each arm (Left +X, Right -X) independently to the character's ORIGINAL stand!
  const fitArmSide = (sideSign: 1 | -1): SideArmFit => {
    const shX = sideSign * Math.max(chestHalfX * 0.98, 0.185);
    const shY = minY + h * 0.795;
    let shZ = chestZ;

    let sideMaxX = 0;
    const guardPts: THREE.Vector3[] = [];
    let guardMaxZ = -Infinity;

    for (const { mesh } of meshItems) {
      const pos = mesh.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 9000));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const sx = v.x * sideSign;
        if (sx < 0.025) continue;
        const ny = yNorm(v.y);
        if (ny >= 0.42 && ny <= 0.88 && sx > sideMaxX) {
          sideMaxX = sx;
        }
        // Detect raised guard arms/fists in front of chest/head surface
        const inFaceZone = ny > 0.81 && Math.abs(v.x) < 0.065;
        const frontThresh = inFaceZone ? headFrontZ + 0.028 : torsoFrontZ + (preferHandsUp ? 0.025 : 0.05);
        if (ny >= 0.58 && ny <= 0.91 && v.z > frontThresh) {
          guardPts.push(v.clone());
          if (v.z > guardMaxZ) guardMaxZ = v.z;
        }
      }
    }

    // A. Wide T-Pose or Wide A-Pose
    if (sideMaxX > 0.36 && guardPts.length < 18) {
      const armSpan = sideMaxX - Math.abs(shX);
      const elXAbs = Math.abs(shX) + armSpan * 0.45;
      const wrXAbs = Math.abs(shX) + armSpan * 0.85;
      let shYS = 0;
      let shZS = 0;
      let shC = 0;
      let elYS = 0;
      let elZS = 0;
      let elC = 0;
      let wrYS = 0;
      let wrZS = 0;
      let wrC = 0;

      for (const { mesh } of meshItems) {
        const pos = mesh.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 8000));
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          const sx = v.x * sideSign;
          const ny = yNorm(v.y);
          if (sx < 0.12 || ny < 0.4 || ny > 0.88) continue;
          if (Math.abs(sx - (Math.abs(shX) + 0.03)) < 0.05) {
            shYS += v.y;
            shZS += v.z;
            shC++;
          }
          if (Math.abs(sx - elXAbs) < 0.07) {
            elYS += v.y;
            elZS += v.z;
            elC++;
          }
          if (Math.abs(sx - wrXAbs) < 0.07) {
            wrYS += v.y;
            wrZS += v.z;
            wrC++;
          }
        }
      }

      const finalShY = shC > 5 ? Math.max(minY + h * 0.75, Math.min(minY + h * 0.84, shYS / shC)) : shY;
      if (shC > 5) shZ = Math.max(-0.14, Math.min(0.14, shZS / shC));
      const finalElY = elC > 5 ? Math.max(minY + h * 0.46, Math.min(minY + h * 0.84, elYS / elC)) : shY;
      const finalElZ = elC > 5 ? Math.max(-0.18, Math.min(0.18, elZS / elC)) : shZ;
      const finalWrY = wrC > 5 ? Math.max(minY + h * 0.4, Math.min(minY + h * 0.84, wrYS / wrC)) : shY;
      const finalWrZ = wrC > 5 ? Math.max(-0.22, Math.min(0.22, wrZS / wrC)) : shZ;

      return {
        poseKind: 'wide',
        shoulder: new THREE.Vector3(shX, finalShY, shZ),
        elbow: new THREE.Vector3(sideSign * elXAbs, finalElY, finalElZ),
        wrist: new THREE.Vector3(sideSign * wrXAbs, finalWrY, finalWrZ),
      };
    }

    // B. Hands-UP Guard Pose (Western Viktor, Middle Eastern Tariq, or explicit guard sculpt)
    const isGuardUp =
      (preferHandsUp && !preferHandsDown) ||
      (!preferHandsDown && guardPts.length >= 16 && guardMaxZ > torsoFrontZ + 0.055);

    if (isGuardUp) {
      // Wrist/Fist: centroid of the forwardmost cluster of raised hand points
      const frontCut = Math.max(torsoFrontZ + 0.035, guardMaxZ - 0.085);
      let wrX = 0;
      let wrY = 0;
      let wrZ = 0;
      let wrN = 0;
      for (const gp of guardPts) {
        if (gp.z >= frontCut) {
          wrX += gp.x;
          wrY += gp.y;
          wrZ += gp.z;
          wrN++;
        }
      }

      if (wrN === 0) {
        // Fallback scan for close/tight fighting guards held near torsoFrontZ
        for (const { mesh } of meshItems) {
          const pos = mesh.geometry.attributes.position;
          const step = Math.max(1, Math.floor(pos.count / 7000));
          for (let i = 0; i < pos.count; i += step) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            const sx = v.x * sideSign;
            const ny = yNorm(v.y);
            if (ny >= 0.65 && ny <= 0.9 && sx >= 0.055 && v.z > chestZ + 0.065) {
              wrX += v.x;
              wrY += v.y;
              wrZ += v.z;
              wrN++;
            }
          }
        }
      }

      const wristVec =
        wrN > 0
          ? new THREE.Vector3(
              sideSign * Math.max(0.075, Math.min(0.32, (wrX / wrN) * sideSign)),
              Math.max(minY + h * 0.69, Math.min(minY + h * 0.89, wrY / wrN)),
              Math.max(torsoFrontZ + 0.055, Math.min(0.42, wrZ / wrN)),
            )
          : new THREE.Vector3(sideSign * 0.14, minY + h * 0.78, torsoFrontZ + 0.14);

      // Elbow: lowest/outermost upper-arm cluster strictly below wrist/fist height
      let elXSum = 0;
      let elYSum = 0;
      let elZSum = 0;
      let elN = 0;
      let shZS = 0;
      let shC = 0;

      for (const { mesh } of meshItems) {
        const pos = mesh.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 8000));
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          const sx = v.x * sideSign;
          const ny = yNorm(v.y);
          if (ny >= 0.74 && ny <= 0.84 && sx >= Math.abs(shX) - 0.01) {
            shZS += v.z;
            shC++;
          }
          if (ny >= 0.55 && ny <= 0.69 && (sx > chestHalfX * 0.88 || v.z > torsoFrontZ + 0.02)) {
            elXSum += v.x;
            elYSum += v.y;
            elZSum += v.z;
            elN++;
          }
        }
      }
      if (shC > 5) shZ = Math.max(-0.12, Math.min(0.12, shZS / shC));

      const maxElbowY = Math.min(minY + h * 0.68, wristVec.y - 0.045);
      const minElbowY = Math.min(minY + h * 0.55, maxElbowY - 0.01);
      const elbowVec =
        elN > 6
          ? new THREE.Vector3(
              sideSign * Math.max(Math.abs(shX) - 0.01, Math.min(0.32, (elXSum / elN) * sideSign)),
              Math.max(minElbowY, Math.min(maxElbowY, elYSum / elN)),
              Math.max(-0.04, Math.min(wristVec.z - 0.03, elZSum / elN)),
            )
          : new THREE.Vector3(
              sideSign * (Math.abs(shX) + 0.045),
              Math.min(maxElbowY, minY + h * 0.625),
              Math.max(shZ + 0.03, (shZ + wristVec.z) * 0.35),
            );

      return {
        poseKind: 'guard_up',
        shoulder: new THREE.Vector3(shX, shY, shZ),
        elbow: elbowVec,
        wrist: wristVec,
      };
    }

    // C. Hands-DOWN Pose (Asian Kenji, African Kofi, or neutral relaxed stand)
    let elXSum = 0;
    let elZSum = 0;
    let elC = 0;
    let wrXSum = 0;
    let wrZSum = 0;
    let wrC = 0;
    let shZS = 0;
    let shC = 0;
    const handMinX = Math.max(waistHalfX + 0.015, hipX + 0.095);

    for (const { mesh } of meshItems) {
      const pos = mesh.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 8000));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const sx = v.x * sideSign;
        const ny = yNorm(v.y);
        if (sx < chestHalfX - 0.005) continue;
        if (ny >= 0.74 && ny <= 0.84) {
          shZS += v.z;
          shC++;
        } else if (ny >= 0.58 && ny <= 0.67 && sx > waistHalfX + 0.015) {
          elXSum += sx;
          elZSum += v.z;
          elC++;
        } else if (ny >= 0.42 && ny <= 0.53 && sx > handMinX) {
          wrXSum += sx;
          wrZSum += v.z;
          wrC++;
        }
      }
    }

    if (shC > 5) shZ = Math.max(-0.12, Math.min(0.12, shZS / shC));
    const elX = elC > 5 ? Math.max(Math.abs(shX) + 0.02, Math.min(0.32, elXSum / elC)) : Math.abs(shX) + 0.04;
    const elZ = elC > 5 ? Math.max(-0.14, Math.min(0.18, elZSum / elC)) : shZ;
    const wrX = wrC > 5 ? Math.max(elX, Math.min(0.36, wrXSum / wrC)) : elX + 0.025;
    const wrZ = wrC > 5 ? Math.max(-0.16, Math.min(0.22, wrZSum / wrC)) : elZ + 0.02;

    return {
      poseKind: 'down',
      shoulder: new THREE.Vector3(shX, shY, shZ),
      elbow: new THREE.Vector3(sideSign * elX, minY + h * 0.625, elZ),
      wrist: new THREE.Vector3(sideSign * wrX, minY + h * 0.475, wrZ),
    };
  };

  const leftFit = fitArmSide(1);
  const rightFit = fitArmSide(-1);

  // 3. Build clean 17-bone anatomical hierarchy matching the character's exact original stand
  const mkBone = (name: string, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    return b;
  };

  const waistZ = (hipZ + chestZ) * 0.5;
  const neckZ = (chestZ + headZ) * 0.5;

  const hips = mkBone('Hips', 0, hipY, hipZ); // 0
  const spine = mkBone('Spine', 0, waistY - hipY, waistZ - hipZ); // 1
  const chest = mkBone('Chest', 0, chestY - waistY, chestZ - waistZ); // 2
  const neck = mkBone('Neck', 0, neckY - chestY, neckZ - chestZ); // 3
  const head = mkBone('Head', 0, headY - neckY, headZ - neckZ); // 4

  const leftArm = mkBone(
    'LeftArm',
    leftFit.shoulder.x,
    leftFit.shoulder.y - chestY,
    leftFit.shoulder.z - chestZ,
  ); // 5
  const leftForeArm = mkBone(
    'LeftForeArm',
    leftFit.elbow.x - leftFit.shoulder.x,
    leftFit.elbow.y - leftFit.shoulder.y,
    leftFit.elbow.z - leftFit.shoulder.z,
  ); // 6
  const leftHand = mkBone(
    'LeftHand',
    leftFit.wrist.x - leftFit.elbow.x,
    leftFit.wrist.y - leftFit.elbow.y,
    leftFit.wrist.z - leftFit.elbow.z,
  ); // 7

  const rightArm = mkBone(
    'RightArm',
    rightFit.shoulder.x,
    rightFit.shoulder.y - chestY,
    rightFit.shoulder.z - chestZ,
  ); // 8
  const rightForeArm = mkBone(
    'RightForeArm',
    rightFit.elbow.x - rightFit.shoulder.x,
    rightFit.elbow.y - rightFit.shoulder.y,
    rightFit.elbow.z - rightFit.shoulder.z,
  ); // 9
  const rightHand = mkBone(
    'RightHand',
    rightFit.wrist.x - rightFit.elbow.x,
    rightFit.wrist.y - rightFit.elbow.y,
    rightFit.wrist.z - rightFit.elbow.z,
  ); // 10

  const legHipY = hipY - 0.04;
  const leftUpLeg = mkBone('LeftUpLeg', hipX, legHipY - hipY, 0); // 11
  const leftLeg = mkBone('LeftLeg', 0, kneeY - legHipY, kneeZ - hipZ); // 12
  const leftFoot = mkBone('LeftFoot', 0, ankleY - kneeY, ankleZ - kneeZ); // 13

  const rightUpLeg = mkBone('RightUpLeg', -hipX, legHipY - hipY, 0); // 14
  const rightLeg = mkBone('RightLeg', 0, kneeY - legHipY, kneeZ - hipZ); // 15
  const rightFoot = mkBone('RightFoot', 0, ankleY - kneeY, ankleZ - kneeZ); // 16

  hips.add(spine);
  spine.add(chest);
  chest.add(neck);
  neck.add(head);

  chest.add(leftArm);
  leftArm.add(leftForeArm);
  leftForeArm.add(leftHand);

  chest.add(rightArm);
  rightArm.add(rightForeArm);
  rightForeArm.add(rightHand);

  hips.add(leftUpLeg);
  leftUpLeg.add(leftLeg);
  leftLeg.add(leftFoot);

  hips.add(rightUpLeg);
  rightUpLeg.add(rightLeg);
  rightLeg.add(rightFoot);

  wrapper.add(hips);
  wrapper.updateMatrixWorld(true);

  const bones: THREE.Bone[] = [
    hips,
    spine,
    chest,
    neck,
    head,
    leftArm,
    leftForeArm,
    leftHand,
    rightArm,
    rightForeArm,
    rightHand,
    leftUpLeg,
    leftLeg,
    leftFoot,
    rightUpLeg,
    rightLeg,
    rightFoot,
  ];

  const avgShoulderX = (Math.abs(leftFit.shoulder.x) + Math.abs(rightFit.shoulder.x)) * 0.5;
  const neckMaxRadius = Math.min(0.105, avgShoulderX * 0.58);
  const torsoHalfDepth = Math.max(0.095, (torsoFrontZ - chestZ) * 1.02);
  const headCenterY = minY + h * 0.90;

  const evalTorsoHalfX = (ny: number): number => {
    if (ny < 0.56) {
      return THREE.MathUtils.lerp(hipX + 0.078, waistHalfX, smoothstep(0.45, 0.56, ny));
    }
    if (ny < 0.74) {
      return THREE.MathUtils.lerp(waistHalfX, chestHalfX, (ny - 0.56) / 0.18);
    }
    // Smoothly taper above upper pecs toward collarbone/neck base so deltoids separate cleanly
    return THREE.MathUtils.lerp(chestHalfX, chestHalfX * 0.68, smoothstep(0.74, 0.835, ny));
  };

  // 4. Weld duplicate UV/normal seam vertices & compute exact signed-surface-distance capsule weights
  const bakedRoot = new THREE.Group();
  bakedRoot.name = 'RiggedFighterRoot';

  const weldHashKey = (x: number, y: number, z: number): number => {
    const qx = Math.max(0, Math.min(8191, Math.round(x * 2000) + 4096));
    const qy = Math.max(0, Math.min(8191, Math.round(y * 2000) + 4096));
    const qz = Math.max(0, Math.min(8191, Math.round(z * 2000) + 4096));
    return qx * 67108864 + qy * 8192 + qz;
  };

  for (const { mesh } of meshItems) {
    const geo = mesh.geometry.clone();
    geo.deleteAttribute('skinIndex');
    geo.deleteAttribute('skinWeight');

    // Bake world transform cleanly into geometry vertices & normals so bindMatrix is exact identity
    const det = mesh.matrixWorld.determinant();
    geo.applyMatrix4(mesh.matrixWorld);
    if (det < 0) {
      if (geo.index) {
        const idx = geo.index.array as Uint16Array | Uint32Array;
        for (let t = 0; t + 2 < idx.length; t += 3) {
          const tmp = idx[t + 1];
          idx[t + 1] = idx[t + 2];
          idx[t + 2] = tmp;
        }
      }
      geo.computeVertexNormals();
    }

    const pos = geo.attributes.position;
    const count = pos.count;

    // 4a. Build spatial weld table + triangle adjacency graph for watertight seams & 1-pass joint polish
    const keyToWeld = new Map<number, number>();
    const vertToWeld = new Int32Array(count);
    const weldPosList: number[] = [];
    let weldCount = 0;

    for (let i = 0; i < count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const k = weldHashKey(vx, vy, vz);
      let w = keyToWeld.get(k);
      if (w === undefined) {
        w = weldCount++;
        keyToWeld.set(k, w);
        weldPosList.push(vx, vy, vz);
      }
      vertToWeld[i] = w;
    }

    const weldAdj: number[][] = Array.from({ length: weldCount }, () => []);
    const linkPair = (wa: number, wb: number) => {
      if (wa === wb) return;
      const listA = weldAdj[wa];
      if (!listA.includes(wb)) listA.push(wb);
      const listB = weldAdj[wb];
      if (!listB.includes(wa)) listB.push(wa);
    };

    const indexAttr = geo.index;
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(count / 3);
    for (let t = 0; t < triCount; t++) {
      const ia = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const ib = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const ic = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
      const wa = vertToWeld[ia];
      const wb = vertToWeld[ib];
      const wc = vertToWeld[ic];
      linkPair(wa, wb);
      linkPair(wb, wc);
      linkPair(wc, wa);
    }

    // 4b. Compute primary anatomical bone weights per welded vertex using signed surface distance
    const weldBoneIdx = new Uint16Array(weldCount * 4);
    const weldBoneWgt = new Float32Array(weldCount * 4);
    const weldCanSmooth = new Uint8Array(weldCount);

    for (let w = 0; w < weldCount; w++) {
      const x = weldPosList[w * 3];
      const y = weldPosList[w * 3 + 1];
      const z = weldPosList[w * 3 + 2];
      const ax = Math.abs(x);
      const ny = yNorm(y);
      const isLeft = x >= 0;
      const fit = isLeft ? leftFit : rightFit;

      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let w0 = 1;
      let w1 = 0;
      let w2 = 0;
      let w3 = 0;

      const upSeg = closestPointOnSegment3D(
        x,
        y,
        z,
        fit.shoulder.x,
        fit.shoulder.y,
        fit.shoulder.z,
        fit.elbow.x,
        fit.elbow.y,
        fit.elbow.z,
        1.0,
      );
      const foreSeg = closestPointOnSegment3D(
        x,
        y,
        z,
        fit.elbow.x,
        fit.elbow.y,
        fit.elbow.z,
        fit.wrist.x,
        fit.wrist.y,
        fit.wrist.z,
        1.32,
      );

      // Signed surface distances to Torso, Head/Neck, Leg, and Arm capsules
      const torsoHalfX = evalTorsoHalfX(ny);
      const torsoZAtY = THREE.MathUtils.lerp(hipZ, chestZ, smoothstep(0.5, 0.74, ny));
      const dTorsoNorm =
        ny <= 0.835
          ? Math.hypot(x / Math.max(0.08, torsoHalfX), (z - torsoZAtY) / torsoHalfDepth)
          : 9.9;
      const sTorso = (dTorsoNorm - 1.0) * torsoHalfX;

      let sHeadNeck = 9.9;
      if (ny > 0.785) {
        const dHead = Math.hypot(x / 0.102, (y - headCenterY) / 0.115, (z - headZ) / 0.115);
        const sHead = (dHead - 1.0) * 0.105;
        const dNeck = ny <= 0.87 ? Math.hypot(x / 0.072, (z - neckZ) / 0.072) : 9.9;
        const sNeck = (dNeck - 1.0) * 0.072;
        sHeadNeck = Math.min(sHead, sNeck);
      }

      let sBody = Math.min(sTorso, sHeadNeck);
      if (ny <= 0.56) {
        const thighZAtY = THREE.MathUtils.lerp(kneeZ, hipZ, smoothstep(0.285, 0.525, ny));
        const thighRad = THREE.MathUtils.lerp(0.078, 0.094, smoothstep(0.285, 0.54, ny));
        const sLeg = Math.hypot(ax - hipX, z - thighZAtY) - thighRad;
        sBody = Math.min(sBody, sLeg);
      }

      let isArm = false;
      // Core safety protection: head/face, sternum/pecs/belly, pelvis/thighs CAN NEVER BE ARMS!
      const isHeadCore = ny >= 0.795 && ax < 0.14;
      const isCenterCore = ax < 0.088 && ny >= 0.48 && ny < 0.82;
      const isTorsoCore =
        ax < torsoHalfX - 0.012 &&
        ny >= 0.50 &&
        ny < 0.79 &&
        (fit.poseKind !== 'guard_up' || z < torsoFrontZ + 0.035);
      const isLegCore =
        ny < 0.49 && (ax < hipX + 0.075 || Math.hypot(ax - hipX, z - hipZ) < 0.095);
      const isCore = isHeadCore || isCenterCore || isTorsoCore || isLegCore;

      if (!isCore) {
        if (fit.poseKind === 'guard_up') {
          const isOuterUpperArm =
            ax > torsoHalfX * 0.78 && upSeg.rawT > -0.12 && upSeg.dist < 0.082 && ny > 0.50 && ny < 0.82;
          const isRaisedGlove =
            z > torsoFrontZ + 0.035 &&
            ax > 0.06 &&
            ny > 0.54 &&
            (foreSeg.dist < 0.075 ||
              Math.hypot(x - fit.wrist.x, y - fit.wrist.y, z - fit.wrist.z) < 0.075);
          isArm = isOuterUpperArm || isRaisedGlove;
        } else if (fit.poseKind === 'wide') {
          const armDist = Math.min(upSeg.dist, foreSeg.dist);
          isArm = armDist < 0.15 && ax > torsoHalfX + 0.005 && upSeg.rawT > -0.08 && ny > 0.36;
        } else {
          // Hands-down stand (Asian Kenji / African Kofi):
          const isHangingUpperArm =
            ax > torsoHalfX + 0.005 && upSeg.dist < 0.082 && ny >= 0.58 && ny <= 0.82;
          const isHangingForeArm =
            ax > waistHalfX + 0.015 && foreSeg.dist < 0.075 && ny >= 0.42 && ny < 0.65;
          isArm = isHangingUpperArm || isHangingForeArm;
        }
      }

      if (isArm) {
        const upArmIdx = isLeft ? 5 : 8;
        const foreArmIdx = isLeft ? 6 : 9;
        const handIdx = isLeft ? 7 : 10;

        if (upSeg.dist <= foreSeg.dist) {
          if (upSeg.t < 0.25) {
            const tSh = smoothstep(-0.1, 0.25, upSeg.rawT);
            b0 = 2; // chest
            w0 = 1 - tSh;
            b1 = upArmIdx;
            w1 = tSh;
            weldCanSmooth[w] = 1;
          } else if (upSeg.t > 0.75) {
            const tEl = smoothstep(0.75, 1.0, upSeg.t) * 0.5;
            b0 = upArmIdx;
            w0 = 1 - tEl;
            b1 = foreArmIdx;
            w1 = tEl;
            weldCanSmooth[w] = 1;
          } else {
            b0 = upArmIdx;
            w0 = 1;
          }
        } else {
          if (foreSeg.t < 0.25) {
            const tEl = 0.5 + smoothstep(0.0, 0.25, foreSeg.t) * 0.5;
            b0 = upArmIdx;
            w0 = 1 - tEl;
            b1 = foreArmIdx;
            w1 = tEl;
            weldCanSmooth[w] = 1;
          } else if (foreSeg.t < 0.82) {
            b0 = foreArmIdx;
            w0 = 1;
          } else if (foreSeg.t <= 1.03) {
            const tWr = smoothstep(0.82, 1.03, foreSeg.t);
            b0 = foreArmIdx;
            w0 = 1 - tWr;
            b1 = handIdx;
            w1 = tWr;
            weldCanSmooth[w] = 1;
          } else {
            b0 = handIdx;
            w0 = 1;
          }
        }
      } else if (y < hipY + 0.02) {
        // Legs & Pelvis: smooth crotch/groin bridge so high kicks never tear inner trousers
        const upLegIdx = isLeft ? 11 : 14;
        const oppUpLegIdx = isLeft ? 14 : 11;
        const legIdx = isLeft ? 12 : 15;
        const footIdx = isLeft ? 13 : 16;

        const pelvisZone = y > hipY - 0.11;
        const hipBridge = pelvisZone
          ? smoothstep(hipY + 0.02, hipY - 0.11, y) * smoothstep(0.0, 0.06, ax)
          : 1.0;

        if (pelvisZone && hipBridge < 0.999) {
          if (ax < 0.032) {
            const crossT = smoothstep(-0.032, 0.032, x);
            const leftShare = hipBridge * crossT;
            const rightShare = hipBridge * (1 - crossT);
            b0 = 0;
            w0 = 1 - hipBridge;
            b1 = 11;
            w1 = leftShare;
            b2 = 14;
            w2 = rightShare;
          } else {
            b0 = 0;
            w0 = 1 - hipBridge;
            b1 = upLegIdx;
            w1 = hipBridge;
          }
          weldCanSmooth[w] = 1;
        } else if (y > kneeY + 0.055) {
          if (ax < 0.025 && y > hipY - 0.22) {
            const sideRatio = smoothstep(0, 0.025, ax) * 0.5 + 0.5;
            b0 = upLegIdx;
            w0 = sideRatio;
            b1 = oppUpLegIdx;
            w1 = 1 - sideRatio;
            weldCanSmooth[w] = 1;
          } else {
            b0 = upLegIdx;
            w0 = 1;
          }
        } else if (y >= kneeY - 0.055) {
          const tKnee = smoothstep(kneeY + 0.055, kneeY - 0.055, y);
          b0 = upLegIdx;
          w0 = 1 - tKnee;
          b1 = legIdx;
          w1 = tKnee;
          weldCanSmooth[w] = 1;
        } else if (y > ankleY + 0.042) {
          b0 = legIdx;
          w0 = 1;
        } else if (y >= ankleY - 0.042) {
          const tAnkle = smoothstep(ankleY + 0.042, ankleY - 0.042, y);
          b0 = legIdx;
          w0 = 1 - tAnkle;
          b1 = footIdx;
          w1 = tAnkle;
          weldCanSmooth[w] = 1;
        } else {
          b0 = footIdx;
          w0 = 1;
        }
      } else {
        // Spine, Chest, Neck, Head & Shoulder Cap
        if (y < waistY - 0.055) {
          b0 = 0; // hips
          w0 = 1;
        } else if (y <= waistY + 0.055) {
          const tW = smoothstep(waistY - 0.055, waistY + 0.055, y);
          b0 = 0;
          w0 = 1 - tW;
          b1 = 1; // spine
          w1 = tW;
          weldCanSmooth[w] = 1;
        } else if (y < chestY - 0.065) {
          b0 = 1;
          w0 = 1;
        } else if (y <= chestY + 0.065) {
          const tC = smoothstep(chestY - 0.065, chestY + 0.065, y);
          b0 = 1;
          w0 = 1 - tC;
          b1 = 2; // chest
          w1 = tC;
          weldCanSmooth[w] = 1;
        } else if (y < neckY - 0.035) {
          b0 = 2;
          w0 = 1;
        } else if (y <= neckY + 0.04) {
          if (ax < neckMaxRadius) {
            const tN = smoothstep(neckY - 0.035, neckY + 0.04, y);
            b0 = 2;
            w0 = 1 - tN;
            b1 = 3; // neck
            w1 = tN;
            weldCanSmooth[w] = 1;
          } else {
            b0 = 2;
            w0 = 1;
          }
        } else if (y <= headY + 0.045) {
          // Above neck base: ears, jaw, hair & headgear cleanly belong to Neck->Head
          const tH = smoothstep(neckY + 0.04, headY + 0.045, y);
          b0 = 3;
          w0 = 1 - tH;
          b1 = 4; // head
          w1 = tH;
          weldCanSmooth[w] = 1;
        } else {
          b0 = 4;
          w0 = 1;
        }
      }

      const sum = w0 + w1 + w2 + w3;
      const inv = sum > 1e-6 ? 1 / sum : 1;
      const wbBase = w * 4;
      weldBoneIdx[wbBase] = b0;
      weldBoneIdx[wbBase + 1] = b1;
      weldBoneIdx[wbBase + 2] = b2;
      weldBoneIdx[wbBase + 3] = b3;
      weldBoneWgt[wbBase] = sum > 1e-6 ? w0 * inv : 1;
      weldBoneWgt[wbBase + 1] = w1 * inv;
      weldBoneWgt[wbBase + 2] = w2 * inv;
      weldBoneWgt[wbBase + 3] = w3 * inv;
    }

    // 4c. Gentle 1-pass joint-ring polish (preserves crisp limb/torso boundary without smearing!)
    const accumBoneW = new Float32Array(17);
    const nextIdx = new Uint16Array(weldCount * 4);
    const nextWgt = new Float32Array(weldCount * 4);
    nextIdx.set(weldBoneIdx);
    nextWgt.set(weldBoneWgt);

    for (let w = 0; w < weldCount; w++) {
      if (!weldCanSmooth[w] || weldAdj[w].length === 0) continue;
      accumBoneW.fill(0);
      const baseW = w * 4;
      for (let j = 0; j < 4; j++) {
        const wt = weldBoneWgt[baseW + j];
        if (wt > 0) accumBoneW[weldBoneIdx[baseW + j]] += wt * 0.75;
      }
      const nbs = weldAdj[w];
      const nbShare = 0.25 / nbs.length;
      for (let k = 0; k < nbs.length; k++) {
        const nbBase = nbs[k] * 4;
        for (let j = 0; j < 4; j++) {
          const wt = weldBoneWgt[nbBase + j];
          if (wt > 0) accumBoneW[weldBoneIdx[nbBase + j]] += wt * nbShare;
        }
      }

      // If primary bone is a core body part (0..4 Hips/Spine/Chest/Neck/Head or 11..16 Legs),
      // strictly eliminate any arm bone weights (5..10) so chest pecs, chin, and thighs stay 100% clean
      const primaryBone = weldBoneIdx[w * 4];
      if (primaryBone < 5 || primaryBone > 10) {
        accumBoneW[5] = 0;
        accumBoneW[6] = 0;
        accumBoneW[7] = 0;
        accumBoneW[8] = 0;
        accumBoneW[9] = 0;
        accumBoneW[10] = 0;
      }

      const nBase = w * 4;
      for (let slot = 0; slot < 4; slot++) {
        let bestB = 0;
        let bestVal = 0;
        for (let b = 0; b < 17; b++) {
          if (accumBoneW[b] > bestVal) {
            bestVal = accumBoneW[b];
            bestB = b;
          }
        }
        nextIdx[nBase + slot] = bestB;
        nextWgt[nBase + slot] = bestVal;
        accumBoneW[bestB] = 0;
      }
      const tot = nextWgt[nBase] + nextWgt[nBase + 1] + nextWgt[nBase + 2] + nextWgt[nBase + 3];
      if (tot > 1e-6) {
        const invTot = 1 / tot;
        nextWgt[nBase] *= invTot;
        nextWgt[nBase + 1] *= invTot;
        nextWgt[nBase + 2] *= invTot;
        nextWgt[nBase + 3] *= invTot;
      } else {
        nextIdx[nBase] = 0;
        nextWgt[nBase] = 1;
      }
    }
    weldBoneIdx.set(nextIdx);
    weldBoneWgt.set(nextWgt);

    // 4d. Expand welded bone weights cleanly back to mesh vertices (watertight UV seams!)
    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const wBase = vertToWeld[i] * 4;
      const vBase = i * 4;
      skinIndices[vBase] = weldBoneIdx[wBase];
      skinIndices[vBase + 1] = weldBoneIdx[wBase + 1];
      skinIndices[vBase + 2] = weldBoneIdx[wBase + 2];
      skinIndices[vBase + 3] = weldBoneIdx[wBase + 3];
      skinWeights[vBase] = weldBoneWgt[wBase];
      skinWeights[vBase + 1] = weldBoneWgt[wBase + 1];
      skinWeights[vBase + 2] = weldBoneWgt[wBase + 2];
      skinWeights[vBase + 3] = weldBoneWgt[wBase + 3];
    }

    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const sm = new THREE.SkinnedMesh(geo, mesh.material);
    sm.name = mesh.name || 'FighterMesh';
    sm.position.set(0, 0, 0);
    sm.rotation.set(0, 0, 0);
    sm.scale.set(1, 1, 1);
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.frustumCulled = false;

    bakedRoot.add(sm);
  }

  // Replace scene contents cleanly with identity-aligned SkinnedMeshes + 17-bone Skeleton
  scene.clear();
  scene.position.set(0, 0, 0);
  scene.rotation.set(0, 0, 0);
  scene.scale.set(1, 1, 1);
  wrapper.remove(hips);
  while (bakedRoot.children.length > 0) {
    scene.add(bakedRoot.children[0]);
  }
  scene.add(hips);
  wrapper.updateMatrixWorld(true);

  const identityBindMatrix = new THREE.Matrix4();
  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      const skeleton = new THREE.Skeleton(bones);
      skeleton.calculateInverses();
      sm.bind(skeleton, identityBindMatrix.clone());
    }
  });

  wrapper.updateMatrixWorld(true);
  return true;
}

function hasValidSkinnedRig(root: THREE.Object3D): boolean {
  let valid = false;
  root.traverse((obj) => {
    if (valid || !(obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    const sm = obj as THREE.SkinnedMesh;
    const skinWeight = sm.geometry?.attributes?.skinWeight;
    const boneCount = sm.skeleton?.bones?.length ?? 0;
    if (!skinWeight || skinWeight.count === 0 || boneCount < 6) return;
    const step = Math.max(1, Math.floor(skinWeight.count / 120));
    for (let i = 0; i < skinWeight.count; i += step) {
      const sum =
        skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
      if (sum > 0.05) {
        valid = true;
        break;
      }
    }
  });
  return valid;
}

function parseGlbBuffer(
  buffer: ArrayBuffer,
  characterId?: CharacterId,
  forceAutoRig: boolean = true,
): Promise<{ template: THREE.Group; scene: THREE.Group; autoRigged: boolean }> {
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer.slice(0),
      '',
      (gltf) => {
        const scene = gltf.scene;
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            m.frustumCulled = false;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat) {
                mat.side = THREE.DoubleSide;
                if ('envMapIntensity' in mat) {
                  (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
                }
              }
            }
          }
        });

        const wrapper = new THREE.Group();
        wrapper.add(scene);
        normalizeModelOrientationAndBounds(wrapper, scene);

        // Keep the user's original rigging and skin weights 100% untouched as authored in their .glb file
        resolve({ template: wrapper, scene, autoRigged: false });
      },
      (err) => reject(err instanceof Error ? err : new Error('Failed to parse GLB 3D model.')),
    );
  });
}

export async function uploadCharacterGlb(
  characterId: CharacterId,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<GlbSlotMeta> {
  if (!file.name.toLowerCase().endsWith('.glb') && !file.name.toLowerCase().endsWith('.gltf')) {
    throw new Error('Please upload a .glb 3D model downloaded from Meshy.');
  }
  if (file.size > MAX_GLB_CLOUD_BYTES) {
    throw new Error('GLB file is too large for shared cloud sync (max 25 MB).');
  }

  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with your verified Admin Google account to save 3D models to the database.');
  }

  onProgress?.(15);
  const buffer = await file.arrayBuffer();
  onProgress?.(40);
  const parsed = await parseGlbBuffer(buffer, characterId, true);
  onProgress?.(70);
  const { bones, boneCount } = extractHumanoidBones(parsed.template);
  const hasSkeleton = Boolean(
    bones.leftArm ||
      bones.rightArm ||
      bones.leftUpLeg ||
      bones.rightUpLeg ||
      bones.spine ||
      bones.hips,
  );

  // Save compact original .glb directly to local cache & IndexedDB (auto-rigged fast on parse!)
  const localVersion = Date.now();
  const initialMeta: GlbSlotMeta = {
    characterId,
    fileName: file.name,
    sizeBytes: buffer.byteLength,
    hasSkeleton,
    autoRigged: parsed.autoRigged,
    boneCount,
    updatedAt: Date.now(),
    version: localVersion,
    cloudSynced: false,
    flipped: false,
  };
  modelCache.set(characterId, { template: parsed.template, meta: initialMeta, buffer });
  await saveBufferToDb(characterId, file.name, buffer, localVersion, false, false).catch(() => {});
  notifyListeners();
  onProgress?.(85);

  let cloudSynced = false;
  let finalVersion = localVersion;
  try {
    const cloudMeta = await saveCloudCharacterModel({
      characterId,
      fileName: file.name,
      buffer,
      hasSkeleton,
      boneCount,
      updatedByUid: user.uid,
      updatedByName: user.displayName || user.email || 'Admin',
      onProgress: (p) => onProgress?.(85 + Math.round(p * 0.15)),
    });
    cloudSynced = true;
    finalVersion = cloudMeta.version;
  } catch (cloudErr) {
    console.warn('Firebase cloud upload skipped (quota reached or network); saved locally in IndexedDB:', cloudErr);
  }

  const finalMeta: GlbSlotMeta = {
    ...initialMeta,
    version: finalVersion,
    cloudSynced,
  };
  modelCache.set(characterId, { template: parsed.template, meta: finalMeta, buffer });
  await saveBufferToDb(characterId, file.name, buffer, finalVersion, cloudSynced, false).catch(() => {});
  notifyListeners();
  onProgress?.(100);
  return finalMeta;
}

export async function syncCharacterGlbToCloud(
  characterId: CharacterId,
  onProgress?: (pct: number) => void,
): Promise<GlbSlotMeta> {
  const entry = modelCache.get(characterId);
  if (!entry) {
    throw new Error('No local 3D model cached in this slot.');
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with your verified Admin Google account to sync 3D models.');
  }

  const cloudMeta = await saveCloudCharacterModel({
    characterId,
    fileName: entry.meta.fileName,
    buffer: entry.buffer,
    hasSkeleton: entry.meta.hasSkeleton,
    boneCount: entry.meta.boneCount,
    updatedByUid: user.uid,
    updatedByName: user.displayName || user.email || 'Admin',
    onProgress,
  });

  const syncedMeta: GlbSlotMeta = {
    ...entry.meta,
    version: cloudMeta.version,
    cloudSynced: true,
    updatedAt: Date.now(),
  };
  modelCache.set(characterId, { ...entry, meta: syncedMeta });
  await saveBufferToDb(
    characterId,
    syncedMeta.fileName,
    entry.buffer,
    cloudMeta.version,
    true,
    entry.meta.flipped,
  ).catch(() => {});
  notifyListeners();
  return syncedMeta;
}

export async function removeCharacterGlb(characterId: CharacterId): Promise<void> {
  const entry = modelCache.get(characterId);
  modelCache.delete(characterId);
  await deleteBufferFromDb(characterId).catch(() => {});
  notifyListeners();
  if (entry?.meta.cloudSynced || auth.currentUser?.emailVerified) {
    await deleteCloudCharacterModel(characterId).catch(() => {});
  }
}

export async function clearAllCharacterGlbs(): Promise<void> {
  modelCache.clear();
  await clearAllBuffersFromDb().catch(() => {});
  notifyListeners();
  if (auth.currentUser?.emailVerified) {
    const allIds: CharacterId[] = ['asian', 'african', 'western', 'middle_eastern'];
    for (const id of allIds) {
      deleteCloudCharacterModel(id).catch(() => {});
    }
  }
}

export async function flipCharacterGlbOrientation(characterId: CharacterId): Promise<void> {
  const entry = modelCache.get(characterId);
  if (!entry) return;
  // Invert orientation by exactly 180° on wrapper
  entry.template.rotation.y += Math.PI;
  entry.template.updateMatrixWorld(true);
  const nextFlipped = !entry.meta.flipped;
  entry.meta.flipped = nextFlipped;
  await saveBufferToDb(
    characterId,
    entry.meta.fileName,
    entry.buffer,
    entry.meta.version,
    entry.meta.cloudSynced,
    nextFlipped,
  ).catch(() => {});
  notifyListeners();
}

export async function reRigCharacterGlb(characterId: CharacterId): Promise<GlbSlotMeta> {
  const entry = modelCache.get(characterId);
  if (!entry) throw new Error('No model cached in this slot.');
  const parsed = await parseGlbBuffer(entry.buffer, characterId, true);
  if (entry.meta.flipped) {
    parsed.template.rotation.y += Math.PI;
    parsed.template.updateMatrixWorld(true);
  }
  const { bones, boneCount } = extractHumanoidBones(parsed.template);
  const updatedMeta: GlbSlotMeta = {
    ...entry.meta,
    autoRigged: parsed.autoRigged,
    boneCount,
    hasSkeleton: Boolean(
      bones.leftArm ||
        bones.rightArm ||
        bones.leftUpLeg ||
        bones.rightUpLeg ||
        bones.spine ||
        bones.hips,
    ),
    updatedAt: Date.now(),
  };
  modelCache.set(characterId, { template: parsed.template, buffer: entry.buffer, meta: updatedMeta });
  await saveBufferToDb(
    characterId,
    entry.meta.fileName,
    entry.buffer,
    entry.meta.version,
    entry.meta.cloudSynced,
    entry.meta.flipped,
  ).catch(() => {});
  notifyListeners();
  return updatedMeta;
}

export async function hydrateStoredGlbs(): Promise<void> {
  // 1. Instant local IndexedDB cache hydration
  let hadLocal = false;
  try {
    const records = await loadAllBuffersFromDb();
    for (const rec of records) {
      try {
        const { template, autoRigged } = await parseGlbBuffer(rec.buffer, rec.characterId, true);
        if (rec.flipped) {
          template.rotation.y += Math.PI;
          template.updateMatrixWorld(true);
        }
        const { bones, boneCount } = extractHumanoidBones(template);
        const hasSkeleton = Boolean(
          bones.leftArm ||
            bones.rightArm ||
            bones.leftUpLeg ||
            bones.rightUpLeg ||
            bones.spine ||
            bones.hips,
        );
        modelCache.set(rec.characterId, {
          template,
          buffer: rec.buffer,
          meta: {
            characterId: rec.characterId,
            fileName: rec.fileName,
            sizeBytes: rec.sizeBytes,
            hasSkeleton,
            autoRigged,
            boneCount,
            updatedAt: rec.updatedAt,
            version: rec.version ?? 0,
            cloudSynced: Boolean(rec.cloudSynced),
            flipped: Boolean(rec.flipped),
          },
        });
        hadLocal = true;
      } catch {
        // Skip corrupt entry
      }
    }
    if (hadLocal) {
      notifyListeners();
    }
  } catch {
    // IndexedDB unavailable
  }

  // 2. Sync shared Admin-uploaded 3D models from Firestore database
  try {
    const cloudList = await fetchCloudCharacterModelsMeta();
    const cloudMap = new Map(cloudList.map((m) => [m.characterId, m]));
    let changed = false;

    // Remove locally cached cloud models if an admin deleted them in Firestore
    for (const [charId, entry] of Array.from(modelCache.entries())) {
      if (entry.meta.cloudSynced && !cloudMap.has(charId)) {
        modelCache.delete(charId);
        await deleteBufferFromDb(charId).catch(() => {});
        changed = true;
      }
    }

    // Download missing or updated models in parallel
    await Promise.all(
      cloudList.map(async (cm) => {
        const existing = modelCache.get(cm.characterId);
        if (
          existing &&
          existing.meta.version === cm.version &&
          existing.meta.sizeBytes === cm.sizeBytes
        ) {
          if (!existing.meta.cloudSynced) {
            existing.meta.cloudSynced = true;
            changed = true;
          }
          return;
        }

        try {
          const buffer = await fetchCloudCharacterModelBuffer(cm);
          const { template, autoRigged } = await parseGlbBuffer(buffer, cm.characterId, true);
          if (existing?.meta.flipped) {
            template.rotation.y += Math.PI;
            template.updateMatrixWorld(true);
          }
          const { bones, boneCount } = extractHumanoidBones(template);
          const hasSkeleton = Boolean(
            bones.leftArm ||
              bones.rightArm ||
              bones.leftUpLeg ||
              bones.rightUpLeg ||
              bones.spine ||
              bones.hips,
          );

          modelCache.set(cm.characterId, {
            template,
            buffer,
            meta: {
              characterId: cm.characterId,
              fileName: cm.fileName,
              sizeBytes: cm.sizeBytes,
              hasSkeleton,
              autoRigged,
              boneCount,
              updatedAt: Date.now(),
              version: cm.version,
              cloudSynced: true,
              flipped: Boolean(existing?.meta.flipped),
            },
          });
          await saveBufferToDb(
            cm.characterId,
            cm.fileName,
            buffer,
            cm.version,
            true,
            Boolean(existing?.meta.flipped),
          ).catch(() => {});
          changed = true;
        } catch (err) {
          const errStr = String(err);
          if (!errStr.includes('Quota') && !errStr.includes('quota') && !errStr.includes('resource-exhausted')) {
            console.error(`Failed to load cloud 3D model ${cm.characterId}:`, err);
          }
        }
      }),
    );

    if (changed) {
      notifyListeners();
    }
  } catch {
    // Offline or Firestore temporarily unreachable — local cache remains active
  }
}

export function getAllGlbMeta(): Partial<Record<CharacterId, GlbSlotMeta>> {
  const out: Partial<Record<CharacterId, GlbSlotMeta>> = {};
  modelCache.forEach((entry, key) => {
    out[key] = entry.meta;
  });
  return out;
}

export function instantiateCharacterGlb(characterId: CharacterId): LoadedGlbInstance | null {
  const entry = modelCache.get(characterId);
  if (!entry) return null;

  const cloned = cloneSkinned(entry.template) as THREE.Group;
  const meshes: THREE.Mesh[] = [];
  const hitFlashMaterials: HitFlashMatRecord[] = [];
  const seenMats = new Set<THREE.Material>();

  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      meshes.push(m);

      // Clone materials per fighter instance so hit flashes don't tint other fighters sharing the model
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => mat.clone());
      } else if (m.material) {
        m.material = m.material.clone();
      }
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (
          mat &&
          !seenMats.has(mat) &&
          'emissive' in mat &&
          (mat as THREE.MeshStandardMaterial).emissive
        ) {
          seenMats.add(mat);
          const std = mat as THREE.MeshStandardMaterial;
          hitFlashMaterials.push({
            mat: std,
            baseEmissive: std.emissive.getHex(),
            baseIntensity: std.emissiveIntensity ?? 1,
          });
        }
      }
    }
  });

  const { bones, restQuats, mappedLimbCount } = extractHumanoidBones(cloned);
  const boneRest = buildBoneRestTable(cloned, bones);
  const hasSkeleton = Boolean(
    bones.leftArm ||
      bones.rightArm ||
      bones.leftUpLeg ||
      bones.rightUpLeg ||
      bones.spine ||
      bones.hips,
  );

  return {
    group: cloned,
    bones,
    boneRest,
    restQuats,
    hasSkeleton,
    mappedLimbCount,
    meshes,
    hitFlashMaterials,
    hipsRestY: bones.hips ? bones.hips.position.y : 0,
  };
}
