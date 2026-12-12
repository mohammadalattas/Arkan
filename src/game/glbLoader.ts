import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CharacterId } from './types';

export interface HumanoidBoneMap {
  hips?: THREE.Bone;
  spine?: THREE.Bone;
  chest?: THREE.Bone;
  head?: THREE.Bone;
  leftArm?: THREE.Bone;
  leftForeArm?: THREE.Bone;
  rightArm?: THREE.Bone;
  rightForeArm?: THREE.Bone;
  leftUpLeg?: THREE.Bone;
  leftLeg?: THREE.Bone;
  rightUpLeg?: THREE.Bone;
  rightLeg?: THREE.Bone;
}

export interface LoadedGlbInstance {
  group: THREE.Group;
  bones: HumanoidBoneMap;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  hasSkeleton: boolean;
  meshes: THREE.Mesh[];
}

export interface GlbSlotMeta {
  characterId: CharacterId;
  fileName: string;
  sizeBytes: number;
  hasSkeleton: boolean;
  boneCount: number;
  updatedAt: number;
}

interface CachedGlbEntry {
  template: THREE.Group;
  meta: GlbSlotMeta;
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
    });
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

async function loadAllBuffersFromDb(): Promise<
  Array<{
    characterId: CharacterId;
    fileName: string;
    sizeBytes: number;
    updatedAt: number;
    buffer: ArrayBuffer;
  }>
> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[^a-z0-9]/g, '');
}

function extractHumanoidBones(root: THREE.Object3D): {
  bones: HumanoidBoneMap;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  boneCount: number;
} {
  const bones: HumanoidBoneMap = {};
  const restQuats = new Map<THREE.Bone, THREE.Quaternion>();
  let boneCount = 0;

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      boneCount++;
      restQuats.set(bone, bone.quaternion.clone());
      const n = normalizeBoneName(bone.name);

      if (!bones.hips && (n === 'hips' || n === 'pelvis' || n === 'root')) {
        bones.hips = bone;
      } else if (!bones.spine && (n === 'spine' || n === 'spine01' || n === 'spine1')) {
        bones.spine = bone;
      } else if (!bones.chest && (n === 'spine2' || n === 'spine02' || n === 'chest' || n === 'upperchest')) {
        bones.chest = bone;
      } else if (!bones.head && (n === 'head' || n === 'headtop')) {
        bones.head = bone;
      } else if (
        !bones.leftArm &&
        (n === 'leftarm' || n === 'leftupperarm' || n === 'upperarml' || n === 'arml' || n === 'lupperarm')
      ) {
        bones.leftArm = bone;
      } else if (
        !bones.leftForeArm &&
        (n === 'leftforearm' || n === 'leftlowerarm' || n === 'forearml' || n === 'lowerarml' || n === 'lforearm')
      ) {
        bones.leftForeArm = bone;
      } else if (
        !bones.rightArm &&
        (n === 'rightarm' || n === 'rightupperarm' || n === 'upperarmr' || n === 'armr' || n === 'rupperarm')
      ) {
        bones.rightArm = bone;
      } else if (
        !bones.rightForeArm &&
        (n === 'rightforearm' || n === 'rightlowerarm' || n === 'forearmr' || n === 'lowerarmr' || n === 'rforearm')
      ) {
        bones.rightForeArm = bone;
      } else if (
        !bones.leftUpLeg &&
        (n === 'leftupleg' || n === 'leftthigh' || n === 'thighl' || n === 'uplegl' || n === 'lthigh')
      ) {
        bones.leftUpLeg = bone;
      } else if (
        !bones.leftLeg &&
        (n === 'leftleg' || n === 'leftcalf' || n === 'leftshin' || n === 'shinl' || n === 'legl' || n === 'lcalf')
      ) {
        bones.leftLeg = bone;
      } else if (
        !bones.rightUpLeg &&
        (n === 'rightupleg' || n === 'rightthigh' || n === 'thighr' || n === 'uplegr' || n === 'rthigh')
      ) {
        bones.rightUpLeg = bone;
      } else if (
        !bones.rightLeg &&
        (n === 'rightleg' || n === 'rightcalf' || n === 'rightshin' || n === 'shinr' || n === 'legr' || n === 'rcalf')
      ) {
        bones.rightLeg = bone;
      }
    }
  });

  return { bones, restQuats, boneCount };
}

function parseGlbBuffer(buffer: ArrayBuffer): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer.slice(0),
      '',
      (gltf) => {
        const scene = gltf.scene;
        // Enable high-fidelity PBR shadows and studio env reflections
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat && 'envMapIntensity' in mat) {
                (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
              }
            }
          }
        });

        // Normalize exact fighter height (1.78m) & ground flush at Y = 0
        const wrapper = new THREE.Group();
        wrapper.add(scene);
        wrapper.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const targetHeight = 1.78;
        const scale = size.y > 0.001 ? targetHeight / size.y : 1;
        scene.scale.multiplyScalar(scale);
        scene.position.set(
          -center.x * scale,
          -box.min.y * scale,
          -center.z * scale,
        );

        resolve(wrapper);
      },
      (err) => reject(err instanceof Error ? err : new Error('Failed to parse GLB 3D model.')),
    );
  });
}

export async function uploadCharacterGlb(
  characterId: CharacterId,
  file: File,
): Promise<GlbSlotMeta> {
  if (!file.name.toLowerCase().endsWith('.glb') && !file.name.toLowerCase().endsWith('.gltf')) {
    throw new Error('Please upload a .glb 3D model downloaded from Meshy.');
  }
  if (file.size > 60 * 1024 * 1024) {
    throw new Error('GLB file is too large (max 60 MB).');
  }
  const buffer = await file.arrayBuffer();
  const template = await parseGlbBuffer(buffer);
  const { bones, boneCount } = extractHumanoidBones(template);
  const hasSkeleton = Boolean(bones.leftArm || bones.rightArm || bones.spine || bones.hips);

  const meta: GlbSlotMeta = {
    characterId,
    fileName: file.name,
    sizeBytes: file.size,
    hasSkeleton,
    boneCount,
    updatedAt: Date.now(),
  };

  modelCache.set(characterId, { template, meta });
  await saveBufferToDb(characterId, file.name, buffer).catch(() => {});
  notifyListeners();
  return meta;
}

export async function removeCharacterGlb(characterId: CharacterId): Promise<void> {
  modelCache.delete(characterId);
  await deleteBufferFromDb(characterId).catch(() => {});
  notifyListeners();
}

export async function hydrateStoredGlbs(): Promise<void> {
  try {
    const records = await loadAllBuffersFromDb();
    for (const rec of records) {
      try {
        const template = await parseGlbBuffer(rec.buffer);
        const { bones, boneCount } = extractHumanoidBones(template);
        const hasSkeleton = Boolean(bones.leftArm || bones.rightArm || bones.spine || bones.hips);
        modelCache.set(rec.characterId, {
          template,
          meta: {
            characterId: rec.characterId,
            fileName: rec.fileName,
            sizeBytes: rec.sizeBytes,
            hasSkeleton,
            boneCount,
            updatedAt: rec.updatedAt,
          },
        });
      } catch {
        // Skip corrupt entry
      }
    }
    if (records.length > 0) {
      notifyListeners();
    }
  } catch {
    // IndexedDB unavailable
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
  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      meshes.push(m);
    }
  });

  const { bones, restQuats } = extractHumanoidBones(cloned);
  const hasSkeleton = Boolean(bones.leftArm || bones.rightArm || bones.spine || bones.hips);
  return {
    group: cloned,
    bones,
    restQuats,
    hasSkeleton,
    meshes,
  };
}
