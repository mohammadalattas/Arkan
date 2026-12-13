import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  auth,
  isFirestoreReadQuotaExceeded,
} from '../firebase';
import {
  deleteCloudCharacterModel,
  fetchCloudCharacterModelBuffer,
  fetchCloudCharacterModelsMeta,
  MAX_GLB_CLOUD_BYTES,
} from '../services/firestoreService';
import { resolveServerHttpUrl, ServerGlbModelSummary } from '../services/multiplayerClient';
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

function fitOriginalGlbBounds(wrapper: THREE.Group, scene: THREE.Group): void {
  wrapper.updateMatrixWorld(true);
  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      (obj as THREE.SkinnedMesh).skeleton?.update();
    }
  });

  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  box.getSize(size);

  // Uniformly scale to arena fighter height (1.78m) without changing proportions, bones, or orientation
  const targetHeight = 1.78;
  const scale = size.y > 0.001 ? targetHeight / size.y : 1;
  scene.scale.multiplyScalar(scale);

  wrapper.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(scene);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  scene.position.x -= center.x;
  scene.position.y -= scaledBox.min.y;
  scene.position.z -= center.z;
  wrapper.updateMatrixWorld(true);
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
): THREE.Quaternion {
  const u = boneDir.clone().normalize();
  _basisY.copy(u).negate();

  if (hingeHint && hingeHint.lengthSq() > 0.01) {
    _basisX.copy(hingeHint).normalize();
  } else if (Math.abs(u.z) < 0.94) {
    _basisX.crossVectors(_fwdRef, u).normalize();
  } else {
    _basisX.crossVectors(_upRef, u).normalize();
  }

  _basisZ.crossVectors(_basisX, _basisY);
  if (_basisZ.lengthSq() < 1e-5) {
    _basisX.crossVectors(_fwdRef, u).normalize();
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

    const restToDownQuat = computeRestToDownQuat(restDirChar);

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

  registerBone(bones.leftClavicle, bones.leftArm, new THREE.Vector3(1, 0, 0));
  registerBone(bones.leftArm, bones.leftForeArm, new THREE.Vector3(1, -0.35, 0));
  registerBone(bones.leftForeArm, bones.leftHand, new THREE.Vector3(1, -0.35, 0));
  registerBone(bones.leftHand, undefined, new THREE.Vector3(1, -0.35, 0));

  registerBone(bones.rightClavicle, bones.rightArm, new THREE.Vector3(-1, 0, 0));
  registerBone(bones.rightArm, bones.rightForeArm, new THREE.Vector3(-1, -0.35, 0));
  registerBone(bones.rightForeArm, bones.rightHand, new THREE.Vector3(-1, -0.35, 0));
  registerBone(bones.rightHand, undefined, new THREE.Vector3(-1, -0.35, 0));

  registerBone(bones.leftUpLeg, bones.leftLeg, new THREE.Vector3(0, -1, 0));
  registerBone(bones.leftLeg, bones.leftFoot, new THREE.Vector3(0, -1, 0));
  registerBone(bones.leftFoot, undefined, new THREE.Vector3(0, 0, 1));

  registerBone(bones.rightUpLeg, bones.rightLeg, new THREE.Vector3(0, -1, 0));
  registerBone(bones.rightLeg, bones.rightFoot, new THREE.Vector3(0, -1, 0));
  registerBone(bones.rightFoot, undefined, new THREE.Vector3(0, 0, 1));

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
      if (hinge.x < 0) hinge.negate();
      hinge.normalize();
      uInfo.restToDownQuat.copy(computeRestToDownQuat(uInfo.restDirChar, hinge));
      lInfo.restToDownQuat.copy(computeRestToDownQuat(lInfo.restDirChar, hinge));
    }
  };
  alignBentLimbHinge(bones.leftArm, bones.leftForeArm, false);
  alignBentLimbHinge(bones.rightArm, bones.rightForeArm, false);
  alignBentLimbHinge(bones.leftUpLeg, bones.leftLeg, true);
  alignBentLimbHinge(bones.rightUpLeg, bones.rightLeg, true);

  return boneRest;
}

function parseGlbBuffer(
  buffer: ArrayBuffer,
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
          }
        });

        const wrapper = new THREE.Group();
        wrapper.add(scene);
        fitOriginalGlbBounds(wrapper, scene);

        resolve({ template: wrapper, scene, autoRigged: false });
      },
      (err) => reject(err instanceof Error ? err : new Error('Failed to parse GLB 3D model.')),
    );
  });
}

async function uploadGlbToServer(params: {
  characterId: CharacterId;
  fileName: string;
  buffer: ArrayBuffer;
  hasSkeleton: boolean;
  boneCount: number;
  version: number;
  idToken: string;
  onProgress?: (pct: number) => void;
}): Promise<ServerGlbModelSummary> {
  const endpoint = resolveServerHttpUrl(`/api/glb/${params.characterId}`);
  if (!endpoint) {
    throw new Error('Shared game server URL is not configured for 3D model hosting.');
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('Authorization', `Bearer ${params.idToken}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Glb-Filename', encodeURIComponent(params.fileName.slice(0, 140)));
    xhr.setRequestHeader('X-Glb-Skeleton', params.hasSkeleton ? 'true' : 'false');
    xhr.setRequestHeader('X-Glb-Bones', String(Math.max(0, Math.round(params.boneCount))));
    xhr.setRequestHeader('X-Glb-Version', String(params.version));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(95, Math.max(5, Math.round((ev.loaded / ev.total) * 95)));
        params.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        try {
          const parsed = JSON.parse(xhr.responseText) as { model?: ServerGlbModelSummary };
          if (parsed?.model) {
            resolve(parsed.model);
            return;
          }
        } catch {
          // Fall through
        }
        resolve({
          characterId: params.characterId,
          fileName: params.fileName,
          sizeBytes: params.buffer.byteLength,
          version: params.version,
          hasSkeleton: params.hasSkeleton,
          boneCount: params.boneCount,
          updatedByName: 'Admin',
          updatedAt: Date.now(),
          url: `/api/glb/${params.characterId}?v=${params.version}`,
        });
      } else {
        let msg = `Server upload failed (${xhr.status}).`;
        try {
          const errJson = JSON.parse(xhr.responseText) as { error?: string };
          if (errJson?.error) msg = errJson.error;
        } catch {
          // Use status message
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading 3D model to server.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out while sending 3D model to server.'));
    xhr.timeout = 120000;
    params.onProgress?.(5);
    xhr.send(params.buffer);
  });
}

async function fetchServerGlbList(): Promise<ServerGlbModelSummary[] | null> {
  const endpoint = resolveServerHttpUrl('/api/glb');
  if (!endpoint) return null;
  try {
    const resp = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { models?: ServerGlbModelSummary[] };
    return Array.isArray(data.models) ? data.models : [];
  } catch {
    return null;
  }
}

async function fetchServerGlbBuffer(model: ServerGlbModelSummary): Promise<ArrayBuffer> {
  const endpoint = resolveServerHttpUrl(
    model.url || `/api/glb/${model.characterId}?v=${model.version}`,
  );
  if (!endpoint) {
    throw new Error('Shared game server URL unavailable.');
  }
  const resp = await fetch(endpoint, { signal: AbortSignal.timeout(45000) });
  if (!resp.ok) {
    throw new Error(`Failed to download ${model.characterId} 3D model (${resp.status}).`);
  }
  return await resp.arrayBuffer();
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
    throw new Error('GLB file is too large for shared server sync (max 25 MB).');
  }

  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with your verified Admin Google account to publish 3D models.');
  }

  const buffer = await file.arrayBuffer();
  const parsed = await parseGlbBuffer(buffer);
  const { bones, boneCount } = extractHumanoidBones(parsed.template);
  const hasSkeleton = Boolean(
    bones.leftArm ||
      bones.rightArm ||
      bones.leftUpLeg ||
      bones.rightUpLeg ||
      bones.spine ||
      bones.hips,
  );

  // Save original .glb directly to local IndexedDB cache first
  const localVersion = Date.now();
  const initialMeta: GlbSlotMeta = {
    characterId,
    fileName: file.name,
    sizeBytes: buffer.byteLength,
    hasSkeleton,
    autoRigged: false,
    boneCount,
    updatedAt: Date.now(),
    version: localVersion,
    cloudSynced: false,
  };
  modelCache.set(characterId, { template: parsed.template, meta: initialMeta, buffer });
  await saveBufferToDb(characterId, file.name, buffer, localVersion, false).catch(() => {});
  notifyListeners();

  try {
    const idToken = await user.getIdToken();
    const serverMeta = await uploadGlbToServer({
      characterId,
      fileName: file.name,
      buffer,
      hasSkeleton,
      boneCount,
      version: localVersion,
      idToken,
      onProgress,
    });

    const syncedMeta: GlbSlotMeta = {
      ...initialMeta,
      version: serverMeta.version,
      cloudSynced: true,
      updatedAt: serverMeta.updatedAt || Date.now(),
    };
    modelCache.set(characterId, { template: parsed.template, meta: syncedMeta, buffer });
    await saveBufferToDb(characterId, file.name, buffer, syncedMeta.version, true).catch(() => {});
    notifyListeners();
    return syncedMeta;
  } catch (err) {
    // Keep cached locally if offline or transient network failure; surface auth/validation errors
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Admin') || msg.includes('Invalid') || msg.includes('token')) {
      throw err;
    }
    return initialMeta;
  }
}

export async function syncCharacterGlbToServer(
  characterId: CharacterId,
  onProgress?: (pct: number) => void,
): Promise<GlbSlotMeta> {
  const entry = modelCache.get(characterId);
  if (!entry) {
    throw new Error('No local 3D model cached in this slot.');
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with your verified Admin Google account to publish 3D models.');
  }

  const idToken = await user.getIdToken();
  const serverMeta = await uploadGlbToServer({
    characterId,
    fileName: entry.meta.fileName,
    buffer: entry.buffer,
    hasSkeleton: entry.meta.hasSkeleton,
    boneCount: entry.meta.boneCount,
    version: entry.meta.version || Date.now(),
    idToken,
    onProgress,
  });

  const syncedMeta: GlbSlotMeta = {
    ...entry.meta,
    version: serverMeta.version,
    cloudSynced: true,
    updatedAt: serverMeta.updatedAt || Date.now(),
  };
  modelCache.set(characterId, { ...entry, meta: syncedMeta });
  await saveBufferToDb(characterId, syncedMeta.fileName, entry.buffer, syncedMeta.version, true).catch(
    () => {},
  );
  notifyListeners();
  return syncedMeta;
}

export const syncCharacterGlbToCloud = syncCharacterGlbToServer;

let pendingSyncPromise: Promise<number> | null = null;

/**
 * Auto-populates any locally cached (LOCAL ONLY / unsynced) .GLB models from an Admin browser
 * onto the shared game server so all players receive them immediately with zero Firestore writes.
 */
export async function syncPendingGlbsToServer(): Promise<number> {
  if (pendingSyncPromise) return pendingSyncPromise;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return 0;

  pendingSyncPromise = (async () => {
    let syncedCount = 0;
    try {
      const serverList = await fetchServerGlbList();
      if (!serverList) return 0;
      const serverMap = new Map(serverList.map((m) => [m.characterId, m]));

      for (const [charId, entry] of Array.from(modelCache.entries())) {
        const serverEntry = serverMap.get(charId);
        const needsUpload =
          !entry.meta.cloudSynced ||
          !serverEntry ||
          entry.meta.version > serverEntry.version;

        if (!needsUpload) continue;
        // Only auto-upload if not already synced elsewhere OR if locally unsynced
        if (entry.meta.cloudSynced && serverEntry) continue;

        try {
          await syncCharacterGlbToServer(charId);
          syncedCount += 1;
        } catch {
          // Non-admin or transient offline — stop auto-sync without interrupting UX
          break;
        }
      }
    } finally {
      pendingSyncPromise = null;
    }
    return syncedCount;
  })();

  return pendingSyncPromise;
}

export async function removeCharacterGlb(characterId: CharacterId): Promise<void> {
  const user = auth.currentUser;
  modelCache.delete(characterId);
  await deleteBufferFromDb(characterId).catch(() => {});
  notifyListeners();

  const endpoint = resolveServerHttpUrl(`/api/glb/${characterId}`);
  if (endpoint && user?.emailVerified) {
    try {
      const idToken = await user.getIdToken();
      await fetch(endpoint, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
    } catch {
      // Non-blocking
    }
  }

  // Best-effort cleanup of legacy Firestore model record if present
  if (user?.emailVerified) {
    await deleteCloudCharacterModel(characterId).catch(() => {});
  }
}

let activeHydration: Promise<void> | null = null;
let localDbHydrated = false;

async function applyServerModelsList(serverList: ServerGlbModelSummary[]): Promise<boolean> {
  const serverMap = new Map(serverList.map((m) => [m.characterId, m]));
  let changed = false;

  // Remove previously server-synced models if an Admin deleted them from the server
  for (const [charId, entry] of Array.from(modelCache.entries())) {
    if (entry.meta.cloudSynced && !serverMap.has(charId)) {
      modelCache.delete(charId);
      await deleteBufferFromDb(charId).catch(() => {});
      changed = true;
    }
  }

  await Promise.all(
    serverList.map(async (sm) => {
      const existing = modelCache.get(sm.characterId);
      if (
        existing &&
        existing.meta.version === sm.version &&
        existing.meta.sizeBytes === sm.sizeBytes
      ) {
        if (!existing.meta.cloudSynced) {
          existing.meta.cloudSynced = true;
          await saveBufferToDb(sm.characterId, sm.fileName, existing.buffer, sm.version, true).catch(
            () => {},
          );
          changed = true;
        }
        return;
      }

      // Preserve a newer unsynced local Admin upload so it can auto-populate to the server
      if (existing && !existing.meta.cloudSynced && existing.meta.version > sm.version) {
        return;
      }

      try {
        const buffer = await fetchServerGlbBuffer(sm);
        const { template } = await parseGlbBuffer(buffer);
        const { bones, boneCount } = extractHumanoidBones(template);
        const hasSkeleton = Boolean(
          bones.leftArm ||
            bones.rightArm ||
            bones.leftUpLeg ||
            bones.rightUpLeg ||
            bones.spine ||
            bones.hips,
        );

        modelCache.set(sm.characterId, {
          template,
          buffer,
          meta: {
            characterId: sm.characterId,
            fileName: sm.fileName,
            sizeBytes: buffer.byteLength,
            hasSkeleton,
            autoRigged: false,
            boneCount,
            updatedAt: sm.updatedAt || Date.now(),
            version: sm.version,
            cloudSynced: true,
          },
        });
        await saveBufferToDb(sm.characterId, sm.fileName, buffer, sm.version, true).catch(
          () => {},
        );
        changed = true;
      } catch (err) {
        console.error(`Failed to load shared 3D model ${sm.characterId} from server:`, err);
      }
    }),
  );

  return changed;
}

export async function hydrateStoredGlbs(serverModelsHint?: ServerGlbModelSummary[]): Promise<void> {
  if (activeHydration && !serverModelsHint) {
    return activeHydration;
  }

  const run = async () => {
    // 1. Instant local IndexedDB cache hydration once on startup
    if (!localDbHydrated) {
      localDbHydrated = true;
      let hadLocal = false;
      try {
        const records = await loadAllBuffersFromDb();
        for (const rec of records) {
          try {
            const { template } = await parseGlbBuffer(rec.buffer);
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
                autoRigged: false,
                boneCount,
                updatedAt: rec.updatedAt,
                version: rec.version ?? 0,
                cloudSynced: Boolean(rec.cloudSynced),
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
    }

    // 2. Fetch shared Admin-uploaded .GLB models directly from game server (free, zero Firestore quota)
    const serverList = serverModelsHint ?? (await fetchServerGlbList());
    let changed = false;
    if (serverList) {
      changed = await applyServerModelsList(serverList);
    }

    // 3. Fallback: if a slot is not on the server yet, check legacy Firestore storage (read-only)
    // and stage with cloudSynced: false so an Admin automatically promotes it to the server
    if (!isFirestoreReadQuotaExceeded()) {
      try {
        const serverSlotSet = new Set((serverList ?? []).map((m) => m.characterId));
        const cloudList = await fetchCloudCharacterModelsMeta();
        for (const cm of cloudList) {
          if (serverSlotSet.has(cm.characterId)) continue;
          const existing = modelCache.get(cm.characterId);
          if (existing && existing.meta.version >= cm.version) continue;
          try {
            const buffer = await fetchCloudCharacterModelBuffer(cm);
            const { template } = await parseGlbBuffer(buffer);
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
                autoRigged: false,
                boneCount,
                updatedAt: Date.now(),
                version: cm.version,
                cloudSynced: false,
              },
            });
            await saveBufferToDb(cm.characterId, cm.fileName, buffer, cm.version, false).catch(
              () => {},
            );
            changed = true;
          } catch {
            // Non-blocking fallback
          }
        }
      } catch {
        // Offline or Firestore quota reached — server & IndexedDB cache remain active
      }
    }

    if (changed) {
      notifyListeners();
    }
  };

  if (serverModelsHint) {
    await run();
    return;
  }

  activeHydration = run().finally(() => {
    activeHydration = null;
  });
  return activeHydration;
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
