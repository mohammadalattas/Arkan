import * as THREE from 'three';
import { ArenaId, SponsoredAd } from './types';
import {
  createBeachSandPBR,
  createBrickPBR,
  createFlagBannerTexture,
  createMallTerrazzoPBR,
  createRingCanvasPBR,
  createSponsorBillboardTexture,
  createStreetAsphaltPBR,
  DynamicCanvasTexture,
  PBRMapSet,
} from './textures';

export interface ArenaFlagDescriptor {
  countryCode: string;
  fighterName: string;
  flagImageUrl: string;
  portraitUrl?: string;
}

export interface TownRectBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TownCornerLayout {
  index: number;
  label: string;
  signX: -1 | 1;
  signZ: -1 | 1;
  dojoCenter: { x: number; z: number };
  dojoBounds: TownRectBounds;
  masterSpawn: { x: number; z: number };
  defenderSpawns: Array<{ x: number; z: number }>;
  hospitalCenter: { x: number; z: number };
  hospitalBounds: TownRectBounds;
  healerPos: { x: number; z: number };
  guardPost: { x: number; z: number };
  attackerSpawns: Array<{ x: number; z: number }>;
}

function makeTownCorner(index: number, label: string, sx: -1 | 1, sz: -1 | 1): TownCornerLayout {
  const dx = sx * 20;
  const dz = sz * 20;
  const hx = sx * 10.5;
  const hz = sz * 22;
  return {
    index,
    label,
    signX: sx,
    signZ: sz,
    dojoCenter: { x: dx, z: dz },
    dojoBounds: { minX: dx - 4.4, maxX: dx + 4.4, minZ: dz - 4.4, maxZ: dz + 4.4 },
    masterSpawn: { x: dx - sx * 5.2, z: dz - sz * 5.2 },
    defenderSpawns: [
      { x: dx - sx * 1.4, z: dz - sz * 1.2 },
      { x: dx + sx * 1.2, z: dz - sz * 1.8 },
    ],
    hospitalCenter: { x: hx, z: hz },
    hospitalBounds: { minX: hx - 3.6, maxX: hx + 3.6, minZ: hz - 3.4, maxZ: hz + 3.4 },
    healerPos: { x: hx, z: hz + sz * 1.2 },
    guardPost: { x: hx, z: hz - sz * 4.2 },
    attackerSpawns: [
      { x: sx * 2.4, z: sz * 3.4 },
      { x: sx * 4.0, z: sz * 1.8 },
    ],
  };
}

export const TOWN_CORNERS: TownCornerLayout[] = [
  makeTownCorner(0, 'SW Corner', -1, 1),
  makeTownCorner(1, 'SE Corner', 1, 1),
  makeTownCorner(2, 'NW Corner', -1, -1),
  makeTownCorner(3, 'NE Corner', 1, -1),
];

export interface ArenaBuildResult {
  group: THREE.Group;
  update: (time: number, dt: number, crowdHype: number) => void;
  setSponsoredAds: (ads: SponsoredAd[]) => void;
  setFighterFlags: (flags: ArenaFlagDescriptor[]) => void;
  setTownCornerColors?: (colors: number[]) => void;
  dispose: () => void;
  backgroundHex: number;
  fogColorHex: number;
  fogNear: number;
  fogFar: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
}

interface SpectatorSlot {
  x: number;
  y: number;
  z: number;
  rotY: number;
  phase: number;
  scaleY: number;
  speed: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _shoulderDummy = new THREE.Object3D();
const _elbowOffset = new THREE.Vector3();

function mergeCrowdGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);
      if (norm) {
        normals[(vOffset + i) * 3] = norm.getX(i);
        normals[(vOffset + i) * 3 + 1] = norm.getY(i);
        normals[(vOffset + i) * 3 + 2] = norm.getZ(i);
      }
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) {
        indices[iOffset + i] = g.index.getX(i) + vOffset;
      }
      iOffset += g.index.count;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function createCrowdPantsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Left & Right tailored legs anchored cleanly at y = 0.0
  [-0.095, 0.095].forEach((lx) => {
    const leg = new THREE.CylinderGeometry(0.082, 0.056, 0.82, 8);
    leg.translate(lx, 0.41, 0);
    parts.push(leg);

    const shoe = new THREE.BoxGeometry(0.095, 0.075, 0.17);
    shoe.translate(lx, 0.038, 0.035);
    parts.push(shoe);
  });
  const pelvis = new THREE.CylinderGeometry(0.18, 0.19, 0.16, 10);
  pelvis.scale(1.05, 1, 0.72);
  pelvis.translate(0, 0.84, 0);
  parts.push(pelvis);
  return mergeCrowdGeometries(parts);
}

function createCrowdTorsoGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.175, 0.0),
    new THREE.Vector2(0.182, 0.14),
    new THREE.Vector2(0.215, 0.34),
    new THREE.Vector2(0.238, 0.46),
    new THREE.Vector2(0.21, 0.54),
    new THREE.Vector2(0.095, 0.58),
  ];
  const torso = new THREE.LatheGeometry(pts, 12);
  torso.scale(1.06, 1.0, 0.72);
  torso.computeVertexNormals();
  return torso;
}

function createCrowdHeadNeckGeometry(): THREE.BufferGeometry {
  const neck = new THREE.CylinderGeometry(0.056, 0.068, 0.11, 8);
  neck.translate(0, 0.03, 0);
  const head = new THREE.SphereGeometry(0.118, 12, 10);
  head.scale(0.86, 1.12, 0.96);
  head.translate(0, 0.17, 0.008);
  return mergeCrowdGeometries([neck, head]);
}

function createCrowdHairGeometry(): THREE.BufferGeometry {
  const crown = new THREE.SphereGeometry(0.123, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  crown.scale(0.9, 1.08, 1.02);
  crown.translate(0, 0.188, -0.004);
  return crown;
}

function createCrowdUpperArmGeometry(): THREE.BufferGeometry {
  // Pivot at shoulder (0,0,0), extends along +Y downward (-0.26m) for clean shoulder-to-elbow hinge
  const arm = new THREE.CylinderGeometry(0.058, 0.047, 0.27, 8);
  arm.translate(0, -0.135, 0);
  return arm;
}

function createCrowdForearmGeometry(): THREE.BufferGeometry {
  // Pivot at elbow (0,0,0), extends -0.25m along local -Y with clenched fist at tip
  const forearm = new THREE.CylinderGeometry(0.045, 0.035, 0.23, 8);
  forearm.translate(0, -0.115, 0);
  const fist = new THREE.SphereGeometry(0.044, 8, 8);
  fist.translate(0, -0.245, 0);
  return mergeCrowdGeometries([forearm, fist]);
}

function createCheeringCrowd(
  slots: SpectatorSlot[],
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): {
  group: THREE.Group;
  update: (time: number, hype: number) => void;
} {
  const count = slots.length;
  const group = new THREE.Group();

  const pantsGeo = trackGeo(createCrowdPantsGeometry());
  const torsoGeo = trackGeo(createCrowdTorsoGeometry());
  const headNeckGeo = trackGeo(createCrowdHeadNeckGeometry());
  const hairGeo = trackGeo(createCrowdHairGeometry());
  const upperArmGeo = trackGeo(createCrowdUpperArmGeometry());
  const forearmGeo = trackGeo(createCrowdForearmGeometry());

  const pantsMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 }));
  const torsoMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.03 }));
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.02 }));
  const hairMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.05 }));

  const pantsInst = new THREE.InstancedMesh(pantsGeo, pantsMat, count);
  const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, count);
  const headNeckInst = new THREE.InstancedMesh(headNeckGeo, skinMat, count);
  const hairInst = new THREE.InstancedMesh(hairGeo, hairMat, count);
  const leftUpperInst = new THREE.InstancedMesh(upperArmGeo, torsoMat, count);
  const rightUpperInst = new THREE.InstancedMesh(upperArmGeo, torsoMat, count);
  const leftForeInst = new THREE.InstancedMesh(forearmGeo, skinMat, count);
  const rightForeInst = new THREE.InstancedMesh(forearmGeo, skinMat, count);

  const allInsts = [
    pantsInst,
    torsoInst,
    headNeckInst,
    hairInst,
    leftUpperInst,
    rightUpperInst,
    leftForeInst,
    rightForeInst,
  ];
  for (const inst of allInsts) {
    inst.frustumCulled = false;
  }

  const shirtPalette = [
    0xc2410c, 0x1d4ed8, 0x15803d, 0x991b1b, 0x334155, 0xd97706, 0x3f495a, 0x0f766e, 0xdbe2ea,
    0x6d28d9, 0x1e293b, 0x9a3412,
  ];
  const pantsPalette = [0x1e2430, 0x262626, 0x1f2937, 0x3f3a34, 0x172554, 0x334155];
  const skinPalette = [0xe8bea0, 0xd49c74, 0x9b6844, 0x4b2e1e, 0xdcb48e, 0x734930];
  const hairPalette = [0x121215, 0x2c1e16, 0x543c26, 0x8d6e46, 0x475569, 0xb91c1c, 0x1d4ed8];

  for (let i = 0; i < count; i++) {
    _color.setHex(pantsPalette[(i * 5) % pantsPalette.length]);
    pantsInst.setColorAt(i, _color);

    _color.setHex(shirtPalette[i % shirtPalette.length]);
    torsoInst.setColorAt(i, _color);
    leftUpperInst.setColorAt(i, _color);
    rightUpperInst.setColorAt(i, _color);

    _color.setHex(skinPalette[(i * 3) % skinPalette.length]);
    headNeckInst.setColorAt(i, _color);
    leftForeInst.setColorAt(i, _color);
    rightForeInst.setColorAt(i, _color);

    _color.setHex(hairPalette[(i * 7) % hairPalette.length]);
    hairInst.setColorAt(i, _color);
  }
  for (const inst of allInsts) {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  group.add(
    pantsInst,
    torsoInst,
    headNeckInst,
    hairInst,
    leftUpperInst,
    rightUpperInst,
    leftForeInst,
    rightForeInst,
  );

  const update = (time: number, hype: number) => {
    const cheerBoost = 1 + hype * 1.95;
    for (let i = 0; i < count; i++) {
      const s = slots[i];
      const role = i % 4; // 0: double fist cheer, 1: single right pump, 2: chest clap, 3: lean & sway
      const wave = Math.sin(time * s.speed * cheerBoost + s.phase);
      const jump = role === 3 && hype < 0.45 ? 0 : Math.max(0, wave) * (0.04 + hype * 0.22);
      const swayZ = Math.sin(time * 2.1 + s.phase) * 0.055;
      const leanX = hype > 0.4 ? 0.08 : 0.03;
      const baseY = s.y + jump;
      const sy = s.scaleY;

      // 1. Trousers & shoes anchored cleanly to baseY
      _dummy.position.set(s.x, baseY, s.z);
      _dummy.rotation.set(0, s.rotY, 0);
      _dummy.scale.set(1, sy, 1);
      _dummy.updateMatrix();
      pantsInst.setMatrixAt(i, _dummy.matrix);

      // 2. Broad-shouldered torso resting on hips (y = 0.88 * sy)
      const hipY = baseY + 0.88 * sy;
      _dummy.position.set(s.x, hipY, s.z);
      _dummy.rotation.set(leanX, s.rotY, swayZ, 'YXZ');
      _dummy.scale.set(1, sy, 1);
      _dummy.updateMatrix();
      torsoInst.setMatrixAt(i, _dummy.matrix);

      // 3. Head + neck + hair/cap seated at top of torso (y = 0.88 + 0.56 = 1.44 * sy)
      const neckY = baseY + 1.43 * sy;
      const headYaw = s.rotY + Math.sin(time * 1.6 + s.phase) * 0.14;
      _dummy.position.set(s.x, neckY, s.z);
      _dummy.rotation.set(leanX * 0.5, headYaw, swayZ * 0.5, 'YXZ');
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      headNeckInst.setMatrixAt(i, _dummy.matrix);

      _dummy.scale.set(1, i % 5 === 0 ? 1.18 : 1.0, i % 5 === 0 ? 1.16 : 1.0);
      _dummy.updateMatrix();
      hairInst.setMatrixAt(i, _dummy.matrix);

      // 4. Articulated Left & Right Arms (sleeved upper arm -> bent skin forearm + fist)
      const cosR = Math.cos(s.rotY);
      const sinR = Math.sin(s.rotY);
      const shY = baseY + 1.35 * sy;
      const armPump = Math.sin(time * (4.8 + hype * 5.2) + s.phase);

      let lUpperX = -0.35;
      let lUpperZ = -0.22;
      let lForeX = -1.35;
      let rUpperX = -0.35;
      let rUpperZ = 0.22;
      let rForeX = -1.35;

      if (role === 0) {
        // Double raised fist cheer
        const raise = 2.05 + armPump * (0.35 + hype * 0.4);
        lUpperX = -raise;
        lUpperZ = -0.32;
        lForeX = -2.35 - armPump * 0.25;
        rUpperX = -raise;
        rUpperZ = 0.32;
        rForeX = -2.35 + armPump * 0.25;
      } else if (role === 1) {
        // Right fist pump, left arm resting bent at chest/waist
        lUpperX = -0.28;
        lUpperZ = -0.18;
        lForeX = -1.25;
        rUpperX = -1.85 - armPump * (0.45 + hype * 0.35);
        rUpperZ = 0.24;
        rForeX = -2.25;
      } else if (role === 2) {
        // Rhythmic applause / chest-level clap
        const clap = Math.abs(Math.sin(time * (6.2 + hype * 4.5) + s.phase)) * 0.24;
        lUpperX = -0.78;
        lUpperZ = 0.14 - clap;
        lForeX = -1.72;
        rUpperX = -0.78;
        rUpperZ = -0.14 + clap;
        rForeX = -1.72;
      } else {
        // Alert spectator leaning in, arms crossed/ready, erupting when hype rises
        const burst = Math.max(0, hype - 0.35) * 2.2;
        lUpperX = -0.45 - burst * (1.2 + armPump * 0.3);
        lUpperZ = -0.18;
        lForeX = -1.55 - burst * 0.6;
        rUpperX = -0.45 - burst * (1.2 - armPump * 0.3);
        rUpperZ = 0.18;
        rForeX = -1.55 - burst * 0.6;
      }

      // Left arm (+X shoulder socket)
      const lShX = s.x + cosR * 0.24;
      const lShZ = s.z - sinR * 0.24;
      _shoulderDummy.position.set(lShX, shY, lShZ);
      _shoulderDummy.rotation.set(lUpperX, s.rotY, lUpperZ, 'YXZ');
      _shoulderDummy.scale.set(1, sy, 1);
      _shoulderDummy.updateMatrix();
      leftUpperInst.setMatrixAt(i, _shoulderDummy.matrix);

      _elbowOffset.set(0, -0.25 * sy, 0).applyEuler(_shoulderDummy.rotation);
      _dummy.position.set(lShX + _elbowOffset.x, shY + _elbowOffset.y, lShZ + _elbowOffset.z);
      _dummy.rotation.set(lForeX, s.rotY, lUpperZ * 0.5, 'YXZ');
      _dummy.scale.set(1, sy, 1);
      _dummy.updateMatrix();
      leftForeInst.setMatrixAt(i, _dummy.matrix);

      // Right arm (-X shoulder socket)
      const rShX = s.x - cosR * 0.24;
      const rShZ = s.z + sinR * 0.24;
      _shoulderDummy.position.set(rShX, shY, rShZ);
      _shoulderDummy.rotation.set(rUpperX, s.rotY, rUpperZ, 'YXZ');
      _shoulderDummy.scale.set(1, sy, 1);
      _shoulderDummy.updateMatrix();
      rightUpperInst.setMatrixAt(i, _shoulderDummy.matrix);

      _elbowOffset.set(0, -0.25 * sy, 0).applyEuler(_shoulderDummy.rotation);
      _dummy.position.set(rShX + _elbowOffset.x, shY + _elbowOffset.y, rShZ + _elbowOffset.z);
      _dummy.rotation.set(rForeX, s.rotY, rUpperZ * 0.5, 'YXZ');
      _dummy.scale.set(1, sy, 1);
      _dummy.updateMatrix();
      rightForeInst.setMatrixAt(i, _dummy.matrix);
    }

    for (const inst of allInsts) {
      inst.instanceMatrix.needsUpdate = true;
    }
  };

  update(0, 0.2);

  return { group, update };
}

function generatePerimeterCrowd(
  radiusX: number,
  radiusZ: number,
  rows: number,
  perRow: number,
  baseY: number,
  rowRise: number,
  squareShape: boolean,
  rowStep = 1.45,
): SpectatorSlot[] {
  const slots: SpectatorSlot[] = [];
  for (let r = 0; r < rows; r++) {
    const rx = radiusX + r * rowStep;
    const rz = radiusZ + r * rowStep;
    const count = perRow + r * 10;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      let x = Math.cos(a) * rx;
      let z = Math.sin(a) * rz;
      if (squareShape) {
        const maxAxis = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        x = (Math.cos(a) / maxAxis) * rx;
        z = (Math.sin(a) / maxAxis) * rz;
      }

      const jitterX = Math.sin(i * 13.7 + r) * 0.24;
      const jitterZ = Math.cos(i * 17.3 + r) * 0.24;
      x += jitterX;
      z += jitterZ;

      slots.push({
        x,
        y: baseY + r * rowRise,
        z,
        rotY: Math.atan2(-x, -z),
        phase: (i * 0.73 + r * 1.9) % (Math.PI * 2),
        scaleY: 0.92 + ((i * 7) % 10) * 0.018,
        speed: 3.1 + ((i * 5) % 7) * 0.22,
      });
    }
  }
  return slots;
}

export function buildArena(arenaId: ArenaId, maxAnisotropy: number): ArenaBuildResult {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const mapSets: PBRMapSet[] = [];
  const dynamicTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackPBR = (ms: PBRMapSet): PBRMapSet => {
    mapSets.push(ms);
    return ms;
  };

  let extraUpdate: ((time: number, dt: number) => void) | null = null;
  let crowdSlots: SpectatorSlot[] = [];

  let backgroundHex = 0x161b26;
  let fogColorHex = 0x161b26;
  let fogNear = 28;
  let fogFar = 90;
  let keyLightColor = 0xffe4c4;
  let keyLightIntensity = 2.2;
  let hemiSkyColor = 0x7da2d4;
  let hemiGroundColor = 0x2a2420;
  let hemiIntensity = 0.9;

  if (arenaId === 'street') {
    backgroundHex = 0x171c29;
    fogColorHex = 0x171c29;
    fogNear = 30;
    fogFar = 98;
    keyLightColor = 0xffcf96;
    keyLightIntensity = 1.65;
    hemiSkyColor = 0x6783b8;
    hemiGroundColor = 0x282320;
    hemiIntensity = 0.62;

    const outerGround = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(180, 180)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.92, metalness: 0.06 })),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.02;
    outerGround.receiveShadow = true;
    group.add(outerGround);

    const asphaltPBR = trackPBR(createStreetAsphaltPBR(maxAnisotropy));
    const court = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(23, 23)),
      trackMat(
        new THREE.MeshStandardMaterial({
          map: asphaltPBR.map,
          normalMap: asphaltPBR.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: asphaltPBR.roughnessMap,
          roughness: 0.92,
          metalness: 0.05,
        }),
      ),
    );
    court.rotation.x = -Math.PI / 2;
    court.receiveShadow = true;
    group.add(court);

    const brickPBR = trackPBR(createBrickPBR(maxAnisotropy));
    const brickMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: brickPBR.map,
        normalMap: brickPBR.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: brickPBR.roughnessMap,
        roughness: 0.9,
      }),
    );
    const roofTrimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x222630, roughness: 0.6, metalness: 0.35 }),
    );
    const sillMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b404c, roughness: 0.72, metalness: 0.2 }),
    );
    const warmWindowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd28a,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.15,
        roughness: 0.2,
      }),
    );

    const buildings: Array<[number, number, number, number, number]> = [
      [-22, -16, 12, 13, 10],
      [-7, -21, 14, 16, 10],
      [9, -20, 13, 14, 10],
      [23, -15, 11, 12, 11],
      [-23, 2, 10, 11, 14],
      [24, 2, 10, 12, 14],
      [-10, 22, 14, 13, 10],
      [10, 22, 14, 14, 10],
    ];

    buildings.forEach(([bx, bz, bw, bh, bd]) => {
      const bGroup = new THREE.Group();
      bGroup.position.set(bx, 0, bz);

      const main = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw, bh, bd)), brickMat);
      main.position.y = bh / 2;
      main.castShadow = true;
      main.receiveShadow = true;
      bGroup.add(main);

      const cornice = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(bw + 0.6, 0.55, bd + 0.6)),
        roofTrimMat,
      );
      cornice.position.y = bh + 0.25;
      bGroup.add(cornice);

      // Rooftop HVAC unit for urban silhouette depth
      const hvac = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.9, 1.8)), sillMat);
      hvac.position.set((bx % 3) * 0.6, bh + 0.95, 0);
      bGroup.add(hvac);

      const faceZ = bz < 0 ? bd / 2 + 0.04 : -bd / 2 - 0.04;
      const sillZ = bz < 0 ? bd / 2 + 0.14 : -bd / 2 - 0.14;
      for (let row = 0; row < 3; row++) {
        for (let col = -1; col <= 1; col++) {
          if ((row + col + Math.abs(bx)) % 2 === 0) continue;
          const wx = col * (bw * 0.26);
          const wy = 3.2 + row * 3.1;
          const win = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.4, 1.8)), warmWindowMat);
          win.position.set(wx, wy, faceZ);
          if (bz > 0) win.rotation.y = Math.PI;
          bGroup.add(win);

          const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.65, 0.16, 0.26)), sillMat);
          sill.position.set(wx, wy - 0.96, sillZ);
          bGroup.add(sill);
        }
      }
      group.add(bGroup);
    });

    const poleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x323844, roughness: 0.34, metalness: 0.82 }),
    );
    const bulbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff0cc,
        emissive: 0xffb347,
        emissiveIntensity: 3.2,
      }),
    );
    const streetBeamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffc66d,
        transparent: true,
        opacity: 0.022,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const lampCoords: Array<[number, number]> = [
      [-11.8, -11.8],
      [11.8, -11.8],
      [-11.8, 11.8],
      [11.8, 11.8],
    ];
    lampCoords.forEach(([lx, lz], idx) => {
      const lamp = new THREE.Group();
      lamp.position.set(lx, 0, lz);
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.6, 10)), poleMat);
      base.position.y = 0.3;
      const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 6.8, 10)), poleMat);
      shaft.position.y = 3.7;
      shaft.castShadow = true;
      const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.1, 0.1)), poleMat);
      arm.position.set(lx > 0 ? -0.7 : 0.7, 7.0, 0);
      const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.18, 0.36)), bulbMat);
      head.position.set(lx > 0 ? -1.35 : 1.35, 6.9, 0);
      const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.6, 6.8, 16, 1, true)), streetBeamMat);
      cone.position.set(lx > 0 ? -1.35 : 1.35, 3.45, 0);
      lamp.add(base, shaft, arm, head, cone);

      if (idx % 2 === 0) {
        const pt = new THREE.PointLight(0xffb347, 8, 16, 1.6);
        pt.position.set(lx > 0 ? -1.35 : 1.35, 6.4, 0);
        lamp.add(pt);
      }
      group.add(lamp);
    });

    const curbMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5b6069, roughness: 0.88, metalness: 0.05 }),
    );
    const crateMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x805a3b, roughness: 0.84, metalness: 0.02 }),
    );
    const drumMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.65, clearcoat: 0.2 }),
    );
    [
      [-12.2, 0, 0.4, 24],
      [12.2, 0, 0.4, 24],
      [0, -12.2, 24, 0.4],
      [0, 12.2, 24, 0.4],
    ].forEach(([cx, cz, cw, cd]) => {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cw, 0.32, cd)), curbMat);
      curb.position.set(cx, 0.16, cz);
      curb.receiveShadow = true;
      group.add(curb);
    });
    [
      [-13.5, -9],
      [13.8, -8.5],
      [-13.2, 8.2],
      [13.4, 8.8],
    ].forEach(([x, z], idx) => {
      const crate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 1.3, 1.3)), crateMat);
      crate.position.set(x, 0.65, z);
      crate.castShadow = true;
      crate.receiveShadow = true;
      group.add(crate);

      const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 14)), drumMat);
      drum.position.set(x + (idx % 2 === 0 ? -1.2 : 1.2), 0.58, z + 0.35);
      drum.castShadow = true;
      group.add(drum);
    });

    crowdSlots = generatePerimeterCrowd(12.8, 12.8, 2, 24, 0, 0.05, true);
  } else if (arenaId === 'ring') {
    backgroundHex = 0x0d1018;
    fogColorHex = 0x0d1018;
    fogNear = 28;
    fogFar = 82;
    keyLightColor = 0xfff5e6;
    keyLightIntensity = 1.78;
    hemiSkyColor = 0x728ec4;
    hemiGroundColor = 0x1e171a;
    hemiIntensity = 0.56;

    const stadiumFloor = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(140, 140)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x13161f, roughness: 0.82, metalness: 0.12 })),
    );
    stadiumFloor.rotation.x = -Math.PI / 2;
    stadiumFloor.position.y = -0.95;
    stadiumFloor.receiveShadow = true;
    group.add(stadiumFloor);

    const ringPBR = trackPBR(createRingCanvasPBR(maxAnisotropy));
    const matSurface = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(18.2, 0.16, 18.2)),
      trackMat(
        new THREE.MeshStandardMaterial({
          map: ringPBR.map,
          normalMap: ringPBR.normalMap,
          normalScale: new THREE.Vector2(0.7, 0.7),
          roughnessMap: ringPBR.roughnessMap,
          roughness: 0.86,
          metalness: 0.02,
        }),
      ),
    );
    matSurface.position.y = -0.08;
    matSurface.receiveShadow = true;
    group.add(matSurface);

    const ringSkirt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(18.4, 0.88, 18.4)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x1b202b, roughness: 0.72, metalness: 0.12 })),
    );
    ringSkirt.position.y = -0.52;
    ringSkirt.receiveShadow = true;
    group.add(ringSkirt);

    // Championship LED ring apron accent ribbon
    const ledStripMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      }),
    );
    [
      [0, -9.23, 18.4, 0.08],
      [0, 9.23, 18.4, 0.08],
      [-9.23, 0, 0.08, 18.4],
      [9.23, 0, 0.08, 18.4],
    ].forEach(([lx, lz, lw, ld]) => {
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(lw, 0.1, ld)), ledStripMat);
      strip.position.set(lx, -0.14, lz);
      group.add(strip);
    });

    const postColors = [0xdc2626, 0x2563eb, 0xe5e7eb, 0xe5e7eb];
    const postMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0x2a2f3a, roughness: 0.22, metalness: 0.9, clearcoat: 0.4 }),
    );
    const chromeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.2, metalness: 0.92 }),
    );
    const corners: Array<[number, number]> = [
      [-8.6, -8.6],
      [8.6, 8.6],
      [8.6, -8.6],
      [-8.6, 8.6],
    ];
    corners.forEach(([cx, cz], idx) => {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 2.2, 16)), postMat);
      post.position.set(cx, 0.6, cz);
      post.castShadow = true;
      group.add(post);

      const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.19, 12, 10)), chromeMat);
      cap.position.set(cx, 1.72, cz);
      group.add(cap);

      const padMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: postColors[idx],
          roughness: 0.3,
          metalness: 0.06,
          clearcoat: 0.48,
          clearcoatRoughness: 0.26,
        }),
      );
      const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 1.45, 16)), padMat);
      pad.position.set(cx * 0.96, 0.85, cz * 0.96);
      pad.castShadow = true;
      group.add(pad);

      // Steel corner turnbuckle rods & tension barrels at all 3 rope heights
      [0.52, 0.98, 1.44].forEach((ry) => {
        const tb = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.42, 8)), chromeMat);
        tb.position.set(cx * 0.98, ry, cz * 0.98);
        tb.rotation.z = Math.PI / 2;
        tb.rotation.y = Math.atan2(cz, cx);
        group.add(tb);
      });
    });

    // Steel ringside entrance stairs on south apron
    const stairMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3f4756, roughness: 0.4, metalness: 0.75 }),
    );
    for (let st = 0; st < 3; st++) {
      const step = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.24, 0.45)), stairMat);
      step.position.set(-5.8, -0.82 + st * 0.28, 9.75 - st * 0.34);
      step.castShadow = true;
      group.add(step);
    }

    // Ringside broadcast commentator desk & studio cameras
    const desk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.88, 1.15)), postMat);
    desk.position.set(0, -0.5, 10.25);
    desk.castShadow = true;
    group.add(desk);
    [-1.4, 1.4].forEach((dx) => {
      const monitor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.38, 0.08)), ledStripMat);
      monitor.position.set(dx, 0.08, 10.25);
      monitor.rotation.x = -0.35;
      group.add(monitor);
    });

    const ropeColors = [0xdc2626, 0xf8fafc, 0x2563eb];
    [0.52, 0.98, 1.44].forEach((ry, rIdx) => {
      const ropeMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: ropeColors[rIdx],
          roughness: 0.44,
          metalness: 0.05,
          clearcoat: 0.14,
        }),
      );
      const ropeGeoX = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 17.2, 12));
      ropeGeoX.rotateZ(Math.PI / 2);
      const ropeGeoZ = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 17.2, 12));
      ropeGeoZ.rotateX(Math.PI / 2);

      const north = new THREE.Mesh(ropeGeoX, ropeMat);
      north.position.set(0, ry, -8.6);
      const south = new THREE.Mesh(ropeGeoX, ropeMat);
      south.position.set(0, ry, 8.6);
      const west = new THREE.Mesh(ropeGeoZ, ropeMat);
      west.position.set(-8.6, ry, 0);
      const east = new THREE.Mesh(ropeGeoZ, ropeMat);
      east.position.set(8.6, ry, 0);
      group.add(north, south, west, east);
    });

    const trussMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.34, metalness: 0.86 }),
    );
    const trussFrame = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(9.5, 0.18, 10, 4)), trussMat);
    trussFrame.rotation.x = Math.PI / 2;
    trussFrame.rotation.z = Math.PI / 4;
    trussFrame.position.y = 8.8;
    group.add(trussFrame);

    const lampGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff8e7 }));
    const beamConeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff1d6,
        transparent: true,
        opacity: 0.022,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const fx = Math.cos(a) * 6.8;
      const fz = Math.sin(a) * 6.8;
      const fixture = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.22, 0.55)), lampGlowMat);
      fixture.position.set(fx, 8.6, fz);
      fixture.rotation.y = -a;
      group.add(fixture);

      // Soft volumetric stadium spotlight cone aimed toward ring center
      const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.2, 9.2, 16, 1, true)), beamConeMat);
      cone.position.set(fx * 0.55, 4.3, fz * 0.55);
      cone.lookAt(0, 0, 0);
      cone.rotateX(Math.PI / 2);
      group.add(cone);
    }

    const bleacherMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1d222e, roughness: 0.78, metalness: 0.16 }),
    );
    for (let t = 0; t < 3; t++) {
      const dist = 12.2 + t * 1.65;
      const h = 0.45 + t * 0.65;
      const northB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dist * 2 + 2, 0.45, 1.5)), bleacherMat);
      northB.position.set(0, -0.95 + h, -dist);
      const southB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dist * 2 + 2, 0.45, 1.5)), bleacherMat);
      southB.position.set(0, -0.95 + h, dist);
      const westB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.45, dist * 2 + 2)), bleacherMat);
      westB.position.set(-dist, -0.95 + h, 0);
      const eastB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.45, dist * 2 + 2)), bleacherMat);
      eastB.position.set(dist, -0.95 + h, 0);
      group.add(northB, southB, westB, eastB);
    }

    crowdSlots = generatePerimeterCrowd(12.2, 12.2, 2, 26, -0.275, 0.65, true, 1.65);
  } else if (arenaId === 'mall') {
    backgroundHex = 0xdbe7f3;
    fogColorHex = 0xdbe7f3;
    fogNear = 46;
    fogFar = 130;
    keyLightColor = 0xfff8eb;
    keyLightIntensity = 1.52;
    hemiSkyColor = 0xcfe4ff;
    hemiGroundColor = 0x8f877d;
    hemiIntensity = 0.68;

    const mallPBR = trackPBR(createMallTerrazzoPBR(maxAnisotropy));
    const floor = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(110, 110)),
      trackMat(
        new THREE.MeshStandardMaterial({
          map: mallPBR.map,
          normalMap: mallPBR.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          roughnessMap: mallPBR.roughnessMap,
          roughness: 0.46,
          metalness: 0.06,
        }),
      ),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    const borderMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0x334155, roughness: 0.24, metalness: 0.25, clearcoat: 0.5 }),
    );
    const inlay = new THREE.Mesh(trackGeo(new THREE.RingGeometry(10.6, 11.1, 56)), borderMat);
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.y = 0.012;
    group.add(inlay);

    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.58, metalness: 0.05 }),
    );
    const columnMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0xd8d5ce, roughness: 0.34, metalness: 0.12, clearcoat: 0.3 }),
    );
    const stainlessMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.92 }),
    );
    const glassRailMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.32,
        roughness: 0.08,
        metalness: 0.15,
        clearcoat: 0.9,
      }),
    );
    const storefrontColors = [0x0f172a, 0x7c2d12, 0x1e3a5f, 0x14532d, 0x581c87];

    [
      [0, -18, 42, 0],
      [0, 18, 42, Math.PI],
      [-21, 0, 38, Math.PI / 2],
      [21, 0, 38, -Math.PI / 2],
    ].forEach(([wx, wz, len, rotY], idx) => {
      const wing = new THREE.Group();
      wing.position.set(wx, 0, wz);
      wing.rotation.y = rotY;

      const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 11, 2.2)), wallMat);
      backWall.position.set(0, 5.5, -2.6);
      backWall.receiveShadow = true;
      wing.add(backWall);

      for (let s = -2; s <= 2; s++) {
        const signMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: storefrontColors[(s + 2 + idx) % storefrontColors.length],
            roughness: 0.28,
            metalness: 0.25,
            clearcoat: 0.4,
          }),
        );
        const shopFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 3.6, 0.4)), signMat);
        shopFrame.position.set(s * 7.2, 2.0, -1.4);
        wing.add(shopFrame);
      }

      const balcony = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 0.55, 4.4)), wallMat);
      balcony.position.set(0, 4.6, 0);
      balcony.castShadow = true;
      balcony.receiveShadow = true;
      wing.add(balcony);

      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 1.05, 0.1)), glassRailMat);
      rail.position.set(0, 5.4, 2.1);
      wing.add(rail);

      // Stainless steel top handrail + evenly spaced stanchion posts
      const topBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 0.08, 0.14)), stainlessMat);
      topBar.position.set(0, 5.95, 2.1);
      wing.add(topBar);
      for (let p = -len / 2 + 2; p <= len / 2 - 2; p += 6) {
        const st = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 8)), stainlessMat);
        st.position.set(p, 5.4, 2.1);
        wing.add(st);
      }

      group.add(wing);
    });

    // Atrium skylight steel beams & sunlit coffers overhead
    for (let b = -12; b <= 12; b += 6) {
      const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(40, 0.35, 0.42)), stainlessMat);
      beam.position.set(0, 12.2, b);
      group.add(beam);
    }

    const planterMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.18 }),
    );
    const foliageMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.68, metalness: 0.02, side: THREE.DoubleSide }),
    );
    [
      [-14, -14],
      [14, -14],
      [-14, 13],
      [14, 13],
    ].forEach(([px, pz]) => {
      const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 0.6, 12, 18)), columnMat);
      col.position.set(px, 6, pz);
      col.castShadow = true;
      group.add(col);

      const plX = px * 0.82;
      const plZ = pz * 0.82;
      const planter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.7, 2.1)), planterMat);
      planter.position.set(plX, 0.35, plZ);
      planter.castShadow = true;
      group.add(planter);

      const rim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.14, 2.26)), columnMat);
      rim.position.set(plX, 0.72, plZ);
      group.add(rim);

      const palmStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 1.3, 10)), planterMat);
      palmStem.position.set(plX, 1.2, plZ);
      group.add(palmStem);

      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.32, 1.75, 5)), foliageMat);
        frond.position.set(plX + Math.cos(ang) * 0.55, 1.85, plZ + Math.sin(ang) * 0.55);
        frond.rotation.z = Math.PI * 0.58;
        frond.rotation.y = -ang;
        frond.scale.set(0.28, 1, 0.9);
        group.add(frond);
      }
    });

    const groundCrowd = generatePerimeterCrowd(12.2, 12.2, 1, 26, 0, 0, false);
    const upperCrowd = generatePerimeterCrowd(17.5, 16.2, 1, 24, 4.9, 0, true);
    crowdSlots = [...groundCrowd, ...upperCrowd];
  } else if (arenaId === 'beach') {
    backgroundHex = 0xf4a261;
    fogColorHex = 0xf4a261;
    fogNear = 46;
    fogFar = 135;
    keyLightColor = 0xffc37a;
    keyLightIntensity = 1.7;
    hemiSkyColor = 0xffd194;
    hemiGroundColor = 0x9c6e44;
    hemiIntensity = 0.66;

    const sandPBR = trackPBR(createBeachSandPBR(maxAnisotropy));
    const sandMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: sandPBR.map,
        normalMap: sandPBR.normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughnessMap: sandPBR.roughnessMap,
        roughness: 0.94,
        metalness: 0.0,
      }),
    );
    const beach = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(220, 220)), sandMat);
    beach.rotation.x = -Math.PI / 2;
    beach.receiveShadow = true;
    group.add(beach);

    const circleRope = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(10.6, 0.09, 10, 56)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.9 })),
    );
    circleRope.rotation.x = Math.PI / 2;
    circleRope.position.y = 0.06;
    group.add(circleRope);

    // Animated rippled ocean water via custom GLSL onBeforeCompile wave shader
    const waterUniforms = { uTime: { value: 0 } };
    const waterMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0b6b84,
        roughness: 0.16,
        metalness: 0.18,
        clearcoat: 0.45,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.65,
      }),
    );
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float wave1 = sin(position.x * 0.28 + uTime * 1.65) * 0.18;
           float wave2 = cos(position.y * 0.35 + uTime * 2.1) * 0.12;
           transformed.z += wave1 + wave2;`,
        );
    };
    const ocean = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(240, 120, 48, 24)), waterMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(0, -0.05, -76);
    group.add(ocean);

    const foamMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.58 }),
    );
    const foam = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(220, 2.2)), foamMat);
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(0, 0.02, -16.8);
    group.add(foam);

    const sunDisc = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(14, 32)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xffe49e, fog: false })),
    );
    sunDisc.position.set(-18, 18, -98);
    group.add(sunDisc);

    // Sculpted coastal shoreline boulders framing the beach
    const rockMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.88, metalness: 0.04 }),
    );
    [
      [-18, -16.2, 2.4],
      [18.5, -16.4, 2.8],
      [-23, -15.5, 3.1],
      [22.5, -15.8, 2.2],
    ].forEach(([rx, rz, rs], idx) => {
      const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(rs, 1)), rockMat);
      rock.scale.set(1.3, 0.68, 1.1);
      rock.rotation.set(idx * 0.5, idx * 1.1, 0);
      rock.position.set(rx, rs * 0.28, rz);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    });

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.92 }));
    const frondMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.65, side: THREE.DoubleSide }),
    );

    const palmCoords: Array<[number, number, number]> = [
      [-15, -11, 0.25],
      [15.5, -10.5, -0.3],
      [-17, 5, 0.4],
      [17.5, 4, -0.35],
      [-11, -15, 0.15],
      [11.5, -15.5, -0.2],
      [-13, 15, 0.28],
      [13.5, 14.5, -0.22],
    ];

    palmCoords.forEach(([px, pz, lean]) => {
      const palm = new THREE.Group();
      palm.position.set(px, 0, pz);
      let topY = 0;
      let offsetX = 0;
      for (let seg = 0; seg < 5; seg++) {
        const segMesh = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.28 - seg * 0.03, 0.32 - seg * 0.03, 1.35, 10)),
          trunkMat,
        );
        segMesh.position.set(offsetX, topY + 0.65, 0);
        segMesh.rotation.z = lean * (seg * 0.25);
        segMesh.castShadow = true;
        palm.add(segMesh);
        topY += 1.25;
        offsetX -= Math.sin(lean * (seg * 0.25)) * 0.8;
      }

      // Two lush layered rings of palm fronds
      for (let ring = 0; ring < 2; ring++) {
        const count = ring === 0 ? 6 : 5;
        for (let f = 0; f < count; f++) {
          const frond = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.45, 3.3, 6)), frondMat);
          const angle = (f / count) * Math.PI * 2 + ring * 0.35;
          frond.position.set(
            offsetX + Math.cos(angle) * (1.15 - ring * 0.18),
            topY + 0.12 + ring * 0.26,
            Math.sin(angle) * (1.15 - ring * 0.18),
          );
          frond.rotation.z = Math.PI * (0.58 - ring * 0.12);
          frond.rotation.y = -angle;
          frond.scale.set(0.3, 1, 1);
          palm.add(frond);
        }
      }
      group.add(palm);
    });

    const flameMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffb74d }));
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const tx = Math.cos(a) * 11.2;
      const tz = Math.sin(a) * 11.2;
      const stake = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 8)),
        trunkMat,
      );
      stake.position.set(tx, 1.1, tz);
      stake.castShadow = true;
      const cup = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.14, 0.08, 0.28, 10)),
        trunkMat,
      );
      cup.position.set(tx, 2.25, tz);
      const flame = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.12, 0.38, 8)), flameMat);
      flame.position.set(tx, 2.54, tz);
      flames.push(flame);
      group.add(stake, cup, flame);

      if (i % 4 === 0) {
        const pt = new THREE.PointLight(0xff9800, 10, 14, 1.7);
        pt.position.set(tx, 2.65, tz);
        group.add(pt);
      }
    }

    extraUpdate = (time: number) => {
      waterUniforms.uTime.value = time;
      foam.position.z = -16.8 + Math.sin(time * 1.35) * 0.85;
      flames.forEach((f, idx) => {
        const flick = 0.85 + Math.sin(time * 14 + idx * 2.1) * 0.24;
        f.scale.set(1, flick, 1);
      });
    };

    crowdSlots = generatePerimeterCrowd(12.6, 12.6, 2, 22, 0, 0.05, false);
  } else if (arenaId === 'town') {
    backgroundHex = 0xbfdcf5;
    fogColorHex = 0xbfdcf5;
    fogNear = 70;
    fogFar = 200;
    keyLightColor = 0xfff5e0;
    keyLightIntensity = 2.1;
    hemiSkyColor = 0xbae6fd;
    hemiGroundColor = 0x7a8a63;
    hemiIntensity = 1.05;

    // Extended meadow ground fading naturally into horizon fog (no floating slab)
    const grassTexCanvas = document.createElement('canvas');
    grassTexCanvas.width = 512;
    grassTexCanvas.height = 512;
    const gCtx = grassTexCanvas.getContext('2d')!;
    gCtx.fillStyle = '#5c7f49';
    gCtx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6500; i++) {
      const gx = (i * 73) % 512;
      const gy = (i * 197 + Math.floor(i / 7) * 29) % 512;
      gCtx.fillStyle = i % 3 === 0 ? 'rgba(134,173,94,0.34)' : 'rgba(64,92,48,0.28)';
      gCtx.fillRect(gx, gy, 3 + (i % 4), 2 + (i % 3));
    }
    const grassTex = new THREE.CanvasTexture(grassTexCanvas);
    grassTex.colorSpace = THREE.SRGBColorSpace;
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(28, 28);
    grassTex.anisotropy = maxAnisotropy;
    dynamicTextures.push(grassTex);

    const meadow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(340, 340)),
      trackMat(new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96, metalness: 0.0 })),
    );
    meadow.rotation.x = -Math.PI / 2;
    meadow.position.y = -0.04;
    meadow.receiveShadow = true;
    group.add(meadow);

    // Cobblestone texture for Town square & roads
    const cobbleCanvas = document.createElement('canvas');
    cobbleCanvas.width = 512;
    cobbleCanvas.height = 512;
    const cCtx = cobbleCanvas.getContext('2d')!;
    cCtx.fillStyle = '#6c7279';
    cCtx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 16; row++) {
      const offset = (row % 2) * 16;
      for (let col = -1; col < 17; col++) {
        const tone = 132 + (((row * 31 + col * 17) * 13) % 44);
        cCtx.fillStyle = `rgb(${tone}, ${tone - 3}, ${tone - 8})`;
        cCtx.fillRect(col * 32 + offset + 2, row * 32 + 2, 28, 28);
      }
    }
    const cobbleTex = new THREE.CanvasTexture(cobbleCanvas);
    cobbleTex.colorSpace = THREE.SRGBColorSpace;
    cobbleTex.wrapS = THREE.RepeatWrapping;
    cobbleTex.wrapT = THREE.RepeatWrapping;
    cobbleTex.repeat.set(5, 5);
    cobbleTex.anisotropy = maxAnisotropy;
    dynamicTextures.push(cobbleTex);

    const cobbleMat = trackMat(
      new THREE.MeshStandardMaterial({ map: cobbleTex, roughness: 0.88, metalness: 0.02 }),
    );
    const curbMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa8a29e, roughness: 0.85, metalness: 0.04 }),
    );
    const plaza = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.5, 0.08, 17.5)), cobbleMat);
    plaza.position.y = -0.01;
    plaza.receiveShadow = true;
    group.add(plaza);

    // Subtle stone fighting circle in center of the Town where students clash
    const centerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(4.4, 4.95, 48)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.8, metalness: 0.05 })),
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.036;
    centerRing.receiveShadow = true;
    group.add(centerRing);

    // Stone cross-roads & outer loop connecting all 4 corners
    const roadNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.06, 56)), cobbleMat);
    roadNS.position.y = -0.02;
    roadNS.receiveShadow = true;
    const roadEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(56, 0.06, 5.6)), cobbleMat);
    roadEW.position.y = -0.02;
    roadEW.receiveShadow = true;
    group.add(roadNS, roadEW);

    // Distant rolling hills ring for rich horizon framing
    const hillMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c784d, roughness: 0.96, metalness: 0.0 }),
    );
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const dist = 88 + (i % 3) * 14;
      const r = 18 + (i % 4) * 5;
      const hill = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(r, 12, 8)), hillMat);
      hill.position.set(Math.cos(ang) * dist, -r * 0.42, Math.sin(ang) * dist);
      hill.scale.set(1.6, 0.52, 1.3);
      group.add(hill);
    }

    // Playable perimeter wooden/stone village wall & boundary hedge at ±31.4m
    const wallStoneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc2b8a3, roughness: 0.88, metalness: 0.02 }),
    );
    const roofTileMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.14 }),
    );
    const wallDefs: Array<[number, number, number, number]> = [
      [0, -31.4, 63.6, 1.1],
      [0, 31.4, 63.6, 1.1],
      [-31.4, 0, 1.1, 63.6],
      [31.4, 0, 1.1, 63.6],
    ];
    wallDefs.forEach(([wx, wz, ww, wd]) => {
      const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ww, 2.0, wd)), wallStoneMat);
      wall.position.set(wx, 1.0, wz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ww + 0.35, 0.28, wd + 0.35)), roofTileMat);
      cap.position.set(wx, 2.1, wz);
      group.add(cap);
    });

    // Shared building materials
    const woodMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5d3d25, roughness: 0.8, metalness: 0.04 }),
    );
    const deckMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x8b6239, roughness: 0.78, metalness: 0.02 }),
    );
    const tatamiMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb5b37c, roughness: 0.88, metalness: 0.02 }),
    );
    const clinicWallMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.76, metalness: 0.02 }),
    );
    const clinicRoofMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.62, metalness: 0.14 }),
    );
    const redCrossMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.25,
        roughness: 0.5,
      }),
    );
    const healPadMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 0.55,
        roughness: 0.4,
        transparent: true,
        opacity: 0.72,
      }),
    );
    const lanternMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.65,
        roughness: 0.4,
      }),
    );
    const defaultCornerColors = [0xd97706, 0x2563eb, 0xdc2626, 0x059669];
    const cornerBannerMats: THREE.MeshStandardMaterial[] = [];
    const healPads: THREE.Mesh[] = [];

    // 4 Corner Dojo + Hospital Compounds
    TOWN_CORNERS.forEach((corner, idx) => {
      const sx = corner.signX;
      const sz = corner.signZ;
      const bannerMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: defaultCornerColors[idx],
          roughness: 0.72,
          metalness: 0.05,
        }),
      );
      cornerBannerMats.push(bannerMat);

      // --- DOJO ---
      const dojoGroup = new THREE.Group();
      dojoGroup.position.set(corner.dojoCenter.x, 0, corner.dojoCenter.z);

      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 0.2, 8.8)), deckMat);
      deck.position.y = 0.06;
      deck.receiveShadow = true;
      dojoGroup.add(deck);

      const tatami = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.8, 0.06, 7.8)), tatamiMat);
      tatami.position.y = 0.17;
      tatami.receiveShadow = true;
      dojoGroup.add(tatami);

      // 4 open timber corner pillars so camera has clean sightlines inside the Dojo
      [-3.9, 3.9].forEach((px) => {
        [-3.9, 3.9].forEach((pz) => {
          const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 4.1, 0.36)), woodMat);
          pillar.position.set(px, 2.08, pz);
          pillar.castShadow = true;
          dojoGroup.add(pillar);
        });
      });

      // Outer back wall (facing away from town center) with master pants-color banner
      const backWallZ = sz * 4.05;
      const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.3, 3.2, 0.28)), wallStoneMat);
      backWall.position.set(0, 1.72, backWallZ);
      backWall.castShadow = true;
      backWall.receiveShadow = true;
      dojoGroup.add(backWall);

      const dojoBanner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 1.1, 0.16)), bannerMat);
      dojoBanner.position.set(0, 2.55, backWallZ - sz * 0.18);
      dojoGroup.add(dojoBanner);

      // Side low decorative trim beam + corner flag strip facing town center
      const frontBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.4, 0.42, 0.34)), bannerMat);
      frontBeam.position.set(0, 3.92, -sz * 3.9);
      dojoGroup.add(frontBeam);

      // Pitched Dojo roof (open eaves high above fighters)
      const roofBase = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.2, 2.2, 4)), roofTileMat);
      roofBase.rotation.y = Math.PI / 4;
      roofBase.position.y = 5.25;
      roofBase.castShadow = true;
      dojoGroup.add(roofBase);

      // Warm entrance lanterns
      [-2.8, 2.8].forEach((lx) => {
        const lan = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), lanternMat);
        lan.position.set(lx, 3.45, -sz * 3.9);
        dojoGroup.add(lan);
      });

      group.add(dojoGroup);

      // --- HOSPITAL ---
      const hospGroup = new THREE.Group();
      hospGroup.position.set(corner.hospitalCenter.x, 0, corner.hospitalCenter.z);

      const hFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 0.14, 6.8)), curbMat);
      hFloor.position.y = 0.04;
      hFloor.receiveShadow = true;
      hospGroup.add(hFloor);

      // White clinic walls — wide open doorway facing town center (-sz)
      const hBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 3.5, 0.28)), clinicWallMat);
      hBack.position.set(0, 1.8, sz * 3.25);
      hBack.castShadow = true;
      hBack.receiveShadow = true;
      hospGroup.add(hBack);

      [-3.38, 3.38].forEach((wx) => {
        const sideW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 3.5, 6.6)), clinicWallMat);
        sideW.position.set(wx, 1.8, 0);
        sideW.castShadow = true;
        hospGroup.add(sideW);
      });

      // Roof + prominent Red Cross clinic sign visible from across the town
      const hRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6, 0.45, 7.2)), clinicRoofMat);
      hRoof.position.y = 3.72;
      hRoof.castShadow = true;
      hospGroup.add(hRoof);

      const signBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 1.5, 0.22)), clinicWallMat);
      signBack.position.set(0, 4.65, -sz * 2.8);
      hospGroup.add(signBack);
      const crossH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.34, 0.26)), redCrossMat);
      crossH.position.set(0, 4.65, -sz * 2.8);
      const crossV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 1.15, 0.26)), redCrossMat);
      crossV.position.set(0, 4.65, -sz * 2.8);
      hospGroup.add(crossH, crossV);

      // Emerald floor healing pad inside hospital where allies recover HP
      const pad = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.4, 2.35, 32)), healPadMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(0, 0.14, 0.2 * sz);
      hospGroup.add(pad);
      healPads.push(pad);

      // Diagonal stone path connecting Dojo entrance to Hospital doorway
      const walkway = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.06, 2.2)), cobbleMat);
      walkway.position.set(corner.dojoCenter.x - sx * 4.7, -0.01, corner.dojoCenter.z - sz * 1.2);
      group.add(walkway);

      group.add(hospGroup);
    });

    // Stylized village trees & lanterns framing the streets (kept out of fighting lanes)
    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 0.9 }));
    const foliageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2e6f40, roughness: 0.85 }));
    const treeCoords: Array<[number, number]> = [
      [-14, 11], [14, 11], [-14, -11], [14, -11],
      [-26, 8], [26, 8], [-26, -8], [26, -8],
      [-6, 27], [6, 27], [-6, -27], [6, -27],
    ];
    treeCoords.forEach(([tx, tz], i) => {
      const tGroup = new THREE.Group();
      tGroup.position.set(tx, 0, tz);
      const trunk = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.3, 2.4, 8)), trunkMat);
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      tGroup.add(trunk);
      const crown = new THREE.Mesh(
        trackGeo(new THREE.DodecahedronGeometry(1.45 + (i % 3) * 0.22, 0)),
        foliageMat,
      );
      crown.position.y = 3.2;
      crown.castShadow = true;
      tGroup.add(crown);
      group.add(tGroup);
    });

    // Roadway lantern posts around center plaza
    [
      [-9.2, -9.2],
      [9.2, -9.2],
      [-9.2, 9.2],
      [9.2, 9.2],
    ].forEach(([lx, lz]) => {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 3.8, 8)), woodMat);
      post.position.set(lx, 1.9, lz);
      post.castShadow = true;
      const orb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 10, 8)), lanternMat);
      orb.position.set(lx, 3.9, lz);
      group.add(post, orb);
    });

    extraUpdate = (time: number) => {
      const pulse = 0.5 + 0.22 * Math.sin(time * 3.2);
      healPadMat.emissiveIntensity = 0.42 + pulse * 0.5;
      healPads.forEach((p, idx) => {
        const s = 0.96 + 0.05 * Math.sin(time * 2.6 + idx);
        p.scale.set(s, s, 1);
      });
    };

    (group.userData as { setTownCornerColors?: (colors: number[]) => void }).setTownCornerColors = (
      colors: number[],
    ) => {
      cornerBannerMats.forEach((mat, i) => {
        const hex = colors[i];
        if (typeof hex === 'number') {
          mat.color.setHex(hex);
          mat.needsUpdate = true;
        }
      });
    };

    // Light village spectators watching along the center square perimeter
    crowdSlots = generatePerimeterCrowd(18.5, 18.5, 1, 10, 0, 0.04, false);
  }

  // --- 3D Sponsored Arena Ad Billboards (3 illuminated perimeter boards) ---
  const boardDist = arenaId === 'town' ? 33.4 : arenaId === 'ring' ? 11.4 : 13.6;
  const boardFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e2432, roughness: 0.35, metalness: 0.78 }),
  );
  const billboardSlots: Array<{ mat: THREE.MeshBasicMaterial; label: string }> = [];
  const billboardPositions: Array<[number, number, number, number, string]> = [
    [0, 3.6, -boardDist, 0, 'MAIN STAGE'],
    [-boardDist, 3.6, 0, Math.PI / 2, 'WEST BOARD'],
    [boardDist, 3.6, 0, -Math.PI / 2, 'EAST BOARD'],
  ];

  const billboardHandles: DynamicCanvasTexture[] = [];
  const flagHandles: DynamicCanvasTexture[] = [];

  billboardPositions.forEach(([bx, by, bz, rotY, label]) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);
    bGroup.rotation.y = rotY;

    // Steel support pillars
    [-2.4, 2.4].forEach((px) => {
      const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.1, by, 10)), boardFrameMat);
      leg.position.set(px, -by / 2, -0.15);
      bGroup.add(leg);
    });

    const casing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 3.1, 0.24)), boardFrameMat);
    casing.castShadow = true;
    bGroup.add(casing);

    const initHandle = createSponsorBillboardTexture(null, label, maxAnisotropy);
    billboardHandles.push(initHandle);
    const faceMat = trackMat(new THREE.MeshBasicMaterial({ map: initHandle.texture }));
    const screen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.9, 2.85)), faceMat);
    screen.position.z = 0.13;
    bGroup.add(screen);

    billboardSlots.push({ mat: faceMat, label });
    group.add(bGroup);
  });

  // --- 3D Fighter Entrance, Portrait & Victory Flag Poles (4 corner arena banners) ---
  const flagPoles: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseRotY: number }> = [];
  const flagDist = arenaId === 'town' ? 28.6 : arenaId === 'ring' ? 10.2 : 12.2;
  const flagCoords: Array<[number, number, number]> = [
    [-flagDist * 0.78, -flagDist * 0.84, 0.38],
    [flagDist * 0.78, -flagDist * 0.84, -0.38],
    [-flagDist * 0.86, flagDist * 0.62, Math.PI * 0.72],
    [flagDist * 0.86, flagDist * 0.62, -Math.PI * 0.72],
  ];

  flagCoords.forEach(([fx, fz, rotY], idx) => {
    const fGroup = new THREE.Group();
    fGroup.position.set(fx, 0, fz);
    fGroup.rotation.y = rotY;

    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 6.2, 10)), boardFrameMat);
    pole.position.y = 3.1;
    pole.castShadow = true;
    fGroup.add(pole);

    const finial = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.12, 10, 10)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.24, metalness: 0.88 })),
    );
    finial.position.y = 6.26;
    fGroup.add(finial);

    const initFlagHandle = createFlagBannerTexture(
      idx % 2 === 0 ? 'AR' : 'VS',
      idx % 2 === 0 ? 'PLAYER 1' : 'CHALLENGER',
      '',
      '',
      maxAnisotropy,
    );
    flagHandles.push(initFlagHandle);

    const flagMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: initFlagHandle.texture,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: initFlagHandle.texture,
        emissiveIntensity: 0.14,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    );
    const flagMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.75, 1.72, 8, 4)), flagMat);
    flagMesh.position.set(1.38, 4.95, 0);
    fGroup.add(flagMesh);

    flagPoles.push({ mesh: flagMesh, mat: flagMat, baseRotY: rotY });
    group.add(fGroup);
  });

  const crowd = createCheeringCrowd(crowdSlots, trackGeo, trackMat);
  group.add(crowd.group);

  const setSponsoredAds = (ads: SponsoredAd[]) => {
    const active = ads.filter((a) => a.status === 'active');
    const prevHandles = billboardHandles.splice(0, billboardHandles.length);
    billboardSlots.forEach((slot, idx) => {
      const ad = active.length > 0 ? active[idx % active.length] : null;
      const newHandle = createSponsorBillboardTexture(ad, slot.label, maxAnisotropy);
      billboardHandles.push(newHandle);
      slot.mat.map = newHandle.texture;
      slot.mat.needsUpdate = true;
    });
    prevHandles.forEach((h) => h.dispose());
  };

  const setFighterFlags = (flags: ArenaFlagDescriptor[]) => {
    if (flags.length === 0) return;
    const prevHandles = flagHandles.splice(0, flagHandles.length);
    flagPoles.forEach((pole, idx) => {
      const desc = flags[idx % flags.length];
      if (!desc) return;
      const newHandle = createFlagBannerTexture(
        desc.countryCode,
        desc.fighterName,
        desc.flagImageUrl,
        desc.portraitUrl || '',
        maxAnisotropy,
      );
      flagHandles.push(newHandle);
      pole.mat.map = newHandle.texture;
      pole.mat.emissiveMap = newHandle.texture;
      pole.mat.needsUpdate = true;
    });
    prevHandles.forEach((h) => h.dispose());
  };

  return {
    group,
    update: (time: number, dt: number, crowdHype: number) => {
      crowd.update(time, crowdHype);
      flagPoles.forEach((fp, idx) => {
        fp.mesh.rotation.y = Math.sin(time * 3.1 + idx * 1.4) * 0.16;
      });
      billboardHandles.forEach((h) => h.update(dt));
      flagHandles.forEach((h) => h.update(dt));
      if (extraUpdate) extraUpdate(time, dt);
    },
    setSponsoredAds,
    setFighterFlags,
    setTownCornerColors: (colors: number[]) => {
      const fn = (group.userData as { setTownCornerColors?: (c: number[]) => void })
        .setTownCornerColors;
      if (fn) fn(colors);
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      mapSets.forEach((ms) => ms.dispose());
      dynamicTextures.forEach((t) => t.dispose());
      billboardHandles.forEach((h) => h.dispose());
      flagHandles.forEach((h) => h.dispose());
    },
    backgroundHex,
    fogColorHex,
    fogNear,
    fogFar,
    keyLightColor,
    keyLightIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
  };
}
