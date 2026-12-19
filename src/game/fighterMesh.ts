import * as THREE from 'three';
import {
  getCharacterGlbPalette,
  instantiateCharacterGlb,
  instantiateMinionGlb,
  LoadedGlbInstance,
} from './glbLoader';
import {
  createFabricPBRMaps,
  createGloveCrestTexture,
  createLeatherPBRMaps,
  createPortraitFaceTexture,
  createSkinPBRMaps,
  createTorsoShadingMap,
  createWristWrapPBRMaps,
  PBRMapSet,
} from './textures';
import { CharacterConfig, FighterStateKind, FightStyleId, TownUnitRole } from './types';

export interface FighterRigOptions {
  role?: TownUnitRole;
  pantsColorOverride?: number;
  pantsAccentOverride?: number;
  scaleOverride?: number;
  useMinionGlb?: boolean;
  skipGlb?: boolean;
}

export interface FighterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  proceduralGroup: THREE.Group;
  glbInstance: LoadedGlbInstance | null;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  contactShadow: THREE.Mesh;
  teamRing: THREE.Mesh;
  shieldAura: THREE.Mesh;
  skinMaterial: THREE.MeshStandardMaterial;
  pantsMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface FirstPersonArmParts {
  root: THREE.Group;
  shoulderPivot: THREE.Group;
  elbowPivot: THREE.Group;
  wristPivot: THREE.Group;
  fingerPips: THREE.Group[];
  fingerDips: THREE.Group[];
  thumbJoint: THREE.Group;
}

export interface FirstPersonLegParts {
  root: THREE.Group;
  hipPivot: THREE.Group;
  kneePivot: THREE.Group;
  anklePivot: THREE.Group;
}

export interface FirstPersonRig {
  root: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  kickLegGroup: THREE.Group;
  leftArm: FirstPersonArmParts;
  rightArm: FirstPersonArmParts;
  leftLeg: FirstPersonLegParts;
  rightLeg: FirstPersonLegParts;
  shieldArc: THREE.Mesh;
  skinMaterial: THREE.MeshStandardMaterial;
  armMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface FighterAnimParams {
  state: FighterStateKind;
  style: FightStyleId;
  stateTime: number;
  stateDuration: number;
  time: number;
  moveSpeed: number;
  aimHead: boolean;
  hitFlash: number;
  capturedPart: 'arm' | 'leg' | null;
  jumpY: number;
  fpsPitch?: number;
  cameraAspect?: number;
  isMobileView?: boolean;
}

interface HandJointHandles {
  group: THREE.Group;
  fingerPips: THREE.Group[];
  fingerDips: THREE.Group[];
  thumbJoint: THREE.Group;
}

function createLatheProfile(profile: Array<[number, number]>, segments = 20): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedTorsoGeometry(config: CharacterConfig): THREE.BufferGeometry {
  const radialSegs = 22;
  const heightSegs = 14;
  const height = 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const chestBulk =
    config.id === 'western'
      ? 1.15
      : config.id === 'middle_eastern'
        ? 1.12
        : config.id === 'african'
          ? 1.11
          : 1.02;
  const waistTaper = config.id === 'african' ? 0.94 : config.id === 'asian' ? 0.95 : 1.02;

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const y = v * height;

    // Base human V-taper silhouette (waist v=0 -> ribs v=0.4 -> chest v=0.72 -> clavicles v=0.88 -> neck v=1.0)
    let rx = 0.162 * waistTaper;
    let rz = 0.118 * waistTaper;
    if (v < 0.35) {
      const k = v / 0.35;
      rx = THREE.MathUtils.lerp(0.162 * waistTaper, 0.184, k);
      rz = THREE.MathUtils.lerp(0.118 * waistTaper, 0.128, k);
    } else if (v < 0.78) {
      const k = (v - 0.35) / 0.43;
      const smooth = k * k * (3 - 2 * k);
      rx = THREE.MathUtils.lerp(0.184, 0.228 * chestBulk, smooth);
      rz = THREE.MathUtils.lerp(0.128, 0.148 * chestBulk, smooth);
    } else if (v < 0.9) {
      const k = (v - 0.78) / 0.12;
      rx = THREE.MathUtils.lerp(0.228 * chestBulk, 0.205 * chestBulk, k);
      rz = THREE.MathUtils.lerp(0.148 * chestBulk, 0.122 * chestBulk, k);
    } else {
      const k = (v - 0.9) / 0.1;
      const smooth = k * k * (3 - 2 * k);
      rx = THREE.MathUtils.lerp(0.205 * chestBulk, 0.088, smooth);
      rz = THREE.MathUtils.lerp(0.122 * chestBulk, 0.084, smooth);
    }

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const phi = u * Math.PI * 2;
      // phi = PI (u = 0.5) faces +Z front; u < 0.5 is -X (viewer left), u > 0.5 is +X (viewer right)
      const dirX = -Math.sin(phi);
      const dirZ = -Math.cos(phi);

      let radX = rx;
      let radZ = rz;

      // Sculpted anterior pectorals, sternal cleft, 6-pack abs & obliques (front dirZ > 0)
      if (dirZ > 0.05) {
        const absX = Math.abs(dirX);
        // Pectoral chest plates (v = 0.56..0.84)
        const pecV = Math.exp(-Math.pow((v - 0.7) / 0.12, 2));
        const pecSide = Math.exp(-Math.pow((absX - 0.44) / 0.28, 2));
        const sternumDip = Math.exp(-Math.pow(absX / 0.12, 2));
        radZ += dirZ * pecV * (0.028 * pecSide - 0.011 * sternumDip);

        // Rectus abdominis 6-pack relief (v = 0.12..0.54)
        const abZoneV = v >= 0.08 && v <= 0.56 ? Math.sin(((v - 0.08) / 0.48) * Math.PI) : 0;
        const abBand = 0.55 + 0.45 * Math.sin(v * Math.PI * 10);
        const abCol = Math.exp(-Math.pow((absX - 0.22) / 0.16, 2));
        const lineaAlba = Math.exp(-Math.pow(absX / 0.08, 2));
        radZ += dirZ * abZoneV * (0.012 * abCol * abBand - 0.006 * lineaAlba);

        // External obliques flanking waist
        const obliqueV = Math.exp(-Math.pow((v - 0.26) / 0.16, 2));
        const obliqueX = Math.exp(-Math.pow((absX - 0.8) / 0.2, 2));
        radX += obliqueV * obliqueX * 0.01;
      } else {
        // Posterior latissimus dorsi & spinal furrow (dirZ < 0)
        const latV = Math.exp(-Math.pow((v - 0.65) / 0.2, 2));
        const absX = Math.abs(dirX);
        const latSwell = Math.exp(-Math.pow((absX - 0.52) / 0.28, 2));
        const spineFurrow = Math.exp(-Math.pow(absX / 0.14, 2));
        radZ += -dirZ * latV * (0.014 * latSwell - 0.01 * spineFurrow);
      }

      positions.push(dirX * radX, y, dirZ * radZ);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedHeadGeometry(config: CharacterConfig): THREE.BufferGeometry {
  // phiStart = -PI/2 ensures u = 0.5 maps cleanly to +Z front without horizontal mirroring
  const geo = new THREE.SphereGeometry(0.118, 22, 16, -Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  const jawSquareness =
    config.id === 'western'
      ? 1.08
      : config.id === 'middle_eastern'
        ? 1.04
        : config.id === 'african'
          ? 0.98
          : 0.92;
  const browHeaviness =
    config.id === 'western' || config.id === 'middle_eastern' ? 1.0 : 0.72;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const r = Math.hypot(x, y, z) || 0.001;
    const nx = x / r;
    const ny = y / r;
    const nz = z / r;
    const absNx = Math.abs(nx);

    // Base human cranium ratio: narrower temples, taller crown-to-chin
    x *= 0.88;
    y *= 1.14;
    z *= 0.98;

    // Jaw & Chin elongation (lower half)
    if (ny < 0) {
      const lowerAmt = -ny;
      y -= lowerAmt * 0.015;
      // Square mandible corners at sides, tapered chin center
      const mandibleFlare = Math.exp(-Math.pow((absNx - 0.56) / 0.22, 2)) * Math.exp(-Math.pow((lowerAmt - 0.52) / 0.25, 2));
      x *= 1 - lowerAmt * 0.24 + mandibleFlare * 0.16 * jawSquareness;
      if (nz > 0) {
        z += nz * Math.exp(-Math.pow((lowerAmt - 0.68) / 0.2, 2)) * Math.exp(-Math.pow(absNx / 0.26, 2)) * 0.014;
      }
    }

    // Back occipital skull curve
    if (nz < -0.25) {
      z -= (-nz - 0.25) * 0.014;
    }

    // Frontal facial anatomy (brow ridge, eye orbits, zygomatic cheeks, nose bridge/tip, lips)
    if (nz > 0.2) {
      const frontWeight = Math.min(1, (nz - 0.2) / 0.55);

      // Brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.24) / 0.12, 2)) * Math.exp(-Math.pow(absNx / 0.55, 2));
      z += frontWeight * brow * 0.0095 * browHeaviness;

      // Eye socket recesses
      const eyeOrbit =
        Math.exp(-Math.pow((absNx - 0.34) / 0.16, 2)) *
        Math.exp(-Math.pow((ny - 0.08) / 0.12, 2));
      z -= frontWeight * eyeOrbit * 0.011;

      // Cheekbones
      const cheek =
        Math.exp(-Math.pow((absNx - 0.52) / 0.2, 2)) *
        Math.exp(-Math.pow((ny + 0.1) / 0.16, 2));
      z += frontWeight * cheek * 0.007;
      x += Math.sign(x) * frontWeight * cheek * 0.004;

      // Integrated sculpted nasal bridge & tip
      const noseWidth = Math.exp(-Math.pow(absNx / 0.14, 2));
      const noseProfile =
        ny > -0.24 && ny < 0.22
          ? Math.sin(((0.22 - ny) / 0.46) * Math.PI * 0.85)
          : 0;
      const tipBoost = Math.exp(-Math.pow((ny + 0.13) / 0.085, 2));
      z += frontWeight * noseWidth * (noseProfile * 0.015 + tipBoost * 0.013);

      // Upper & lower lips ridge
      const lipRidge =
        Math.exp(-Math.pow(absNx / 0.25, 2)) *
        Math.exp(-Math.pow((ny + 0.36) / 0.08, 2));
      z += frontWeight * lipRidge * 0.007;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds portrait-accurate bare fist or stitched leather MMA glove matching Tariq (olive-gray/dark strap)
 * and Kofi (jet-black/cream-white cuff) or clean bare hands/wrists for Kenji & Viktor.
 */
function createSculptedPalmGeometry(scale: number, hasGloves: boolean): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(0.09 * scale, 0.114 * scale, 0.044 * scale, 6, 8, 4);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const halfW = 0.045 * scale;
  const halfH = 0.057 * scale;
  const halfD = 0.022 * scale;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = THREE.MathUtils.clamp(x / halfW, -1, 1);
    const ny = THREE.MathUtils.clamp(y / halfH, -1, 1); // +1 wrist, -1 knuckles
    const nz = THREE.MathUtils.clamp(z / halfD, -1, 1); // +1 dorsal, -1 palm

    // Organic superellipsoid edge rounding (eliminates all boxiness)
    const rLen = Math.hypot(nx, ny * 0.85, nz) || 1;
    const roundPull = rLen > 1 ? 1 / Math.pow(rLen, 0.36) : 1;
    x *= roundPull;
    y *= roundPull;
    z *= roundPull;

    // Taper smoothly toward wrist (ny > 0) and widen softly across metacarpals (ny < 0)
    const wristFrac = THREE.MathUtils.clamp((ny + 1) * 0.5, 0, 1);
    const widthCurve = THREE.MathUtils.lerp(1.08, 0.78, Math.pow(wristFrac, 1.3));
    x *= widthCurve;

    // Arched dorsal metacarpal bulge (+Z) & sculpted palmar cup (-Z)
    const palmHollow = Math.exp(-Math.pow(nx / 0.55, 2)) * Math.exp(-Math.pow(ny / 0.65, 2));
    if (nz > 0) {
      const arch = Math.exp(-Math.pow(nx / 0.72, 2)) * (1 - wristFrac * 0.35);
      z += arch * 0.006 * scale;
      if (!hasGloves && ny < 0.35) {
        // Subtle 4 dorsal extensor tendon ridges running down toward knuckles
        const tendonRipple = Math.pow(Math.max(0, Math.cos(nx * Math.PI * 3.8)), 2);
        z += tendonRipple * 0.0022 * scale * (1 - Math.abs(ny + 0.2));
      }
    } else {
      z += palmHollow * 0.0055 * scale;
    }

    // Center palm so y = 0 sits at wrist joint and y = -0.114*scale sits at MCP knuckle line
    y -= halfH * 1.05;
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function createSculptedPhalanxGeometry(radius: number, length: number): THREE.BufferGeometry {
  const segs = 8;
  const profile: Array<[number, number]> = [
    [radius * 0.88, 0.003],
    [radius * 1.09, -length * 0.08], // proximal joint condyle swell
    [radius * 0.94, -length * 0.32],
    [radius * 0.9, -length * 0.58], // slender bone diaphysis waist
    [radius * 0.98, -length * 0.82],
    [radius * 0.92, -length * 0.94],
    [radius * 0.58, -length * 0.99],
    [0.001, -length],
  ];
  const geo = createLatheProfile(profile, segs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    // Slightly flatten palmar flexor pad (-Z) while keeping dorsal side (+Z) convex
    if (z < 0) {
      pos.setZ(i, z * 0.84);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createCurvedNailGeometry(width: number, length: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 2, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / Math.max(width * 0.5, 0.0001);
    const ny = y / Math.max(length * 0.5, 0.0001);
    // Transverse nail arch curving naturally over finger tip
    const z = (1 - nx * nx) * width * 0.24 - ny * ny * 0.0008;
    // Slightly taper cuticle base and round free nail edge
    const edgeRound = 1 - Math.pow(ny, 2) * 0.16;
    pos.setXYZ(i, x * edgeRound, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSculptedMmaGlovePadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(0.106, 0.132, 0.064, 8, 10, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hw = 0.053;
  const hh = 0.066;
  const hd = 0.032;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = THREE.MathUtils.clamp(x / hw, -1, 1);
    const ny = THREE.MathUtils.clamp(y / hh, -1, 1); // +1 wrist cuff, -1 knuckle brow
    const nz = THREE.MathUtils.clamp(z / hd, -1, 1); // +1 outer pad face, -1 inner palm cavity

    const rLen = Math.hypot(nx * 0.92, ny * 0.88, nz * 0.96) || 1;
    const roundPull = rLen > 1 ? 1 / Math.pow(rLen, 0.44) : 1;
    x *= roundPull;
    y *= roundPull;
    z *= roundPull;

    const wristToKnuckle = THREE.MathUtils.clamp((1 - ny) * 0.5, 0, 1); // 0 wrist -> 1 knuckle tip
    // Taper smoothly at wrist cuff and flare ergonomically over the knuckle striking dome
    const widthScale = THREE.MathUtils.lerp(0.82, 1.06, Math.sin(wristToKnuckle * Math.PI * 0.65));
    x *= widthScale;

    if (nz > 0) {
      // Thick high-density molded foam dome over knuckles with subtle transverse flex grooves
      const knuckleDome = Math.exp(-Math.pow((wristToKnuckle - 0.68) / 0.3, 2));
      const flexGroove1 = Math.exp(-Math.pow((wristToKnuckle - 0.36) / 0.045, 2));
      const flexGroove2 = Math.exp(-Math.pow((wristToKnuckle - 0.78) / 0.045, 2));
      const arch = Math.exp(-Math.pow(nx / 0.85, 2));
      z += arch * (knuckleDome * 0.017 - flexGroove1 * 0.004 - flexGroove2 * 0.0035);
      // Roll knuckle lip slightly palmward at the fingertip edge (wristToKnuckle -> 1)
      if (wristToKnuckle > 0.78) {
        z -= (wristToKnuckle - 0.78) * 0.048;
      }
    } else {
      // Slightly wrap side bolsters inward around hand edges while leaving inner palm open
      const edgeWrap = Math.pow(Math.abs(nx), 2.2);
      z -= edgeWrap * 0.009;
      const centerHollow = Math.exp(-Math.pow(nx / 0.58, 2));
      z += centerHollow * 0.008;
    }

    y -= 0.092;
    z += 0.018;
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds portrait-accurate bare fist or stitched leather MMA glove matching Tariq (olive-gray/dark strap)
 * and Kofi (jet-black/cream-white cuff) or clean bare hands/wrists for Kenji & Viktor.
 */
function buildHandOrGlove(
  config: CharacterConfig,
  side: -1 | 1,
  skinMat: THREE.Material,
  gloveMat: THREE.Material,
  gloveCuffMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  highDetail = false,
  wrapMat?: THREE.Material,
  buckleMetalMat?: THREE.Material,
  crestMat?: THREE.Material,
  nailMat?: THREE.Material,
  palmMat?: THREE.Material,
  gloveInnerMat?: THREE.Material,
): HandJointHandles {
  const g = new THREE.Group();
  const fingerPips: THREE.Group[] = [];
  const fingerDips: THREE.Group[] = [];
  const thumbJoint = new THREE.Group();
  const innerSkinMat = palmMat ?? skinMat;
  const gloveTrimMat = gloveInnerMat ?? gloveMat;

  const fistScale = config.id === 'western' ? 1.05 : config.id === 'asian' ? 0.96 : 1.0;

  // Exposed sculpted inner palm + thenar base for both bare hands and open-palm MMA gloves
  const palmMesh = new THREE.Mesh(
    trackGeo(createSculptedPalmGeometry(fistScale, config.hasGloves)),
    config.hasGloves ? innerSkinMat : skinMat,
  );
  g.add(palmMesh);

  if (config.hasGloves) {
    if (highDetail && wrapMat) {
      // Exposed athletic cotton wrist wrap peeking out above Velcro strap
      const innerWrap = new THREE.Mesh(
        trackGeo(
          createLatheProfile(
            [
              [0.053, -0.004],
              [0.051, 0.024],
              [0.048, 0.058],
            ],
            16,
          ),
        ),
        wrapMat,
      );
      innerWrap.scale.set(1.04, 1.0, 0.8);
      g.add(innerWrap);
    }

    // Contoured anatomical Velcro wrist cuff (tapered ergonomic profile, not a hard cylinder)
    const cuffGeo = trackGeo(
      createLatheProfile(
        [
          [0.052, -0.066],
          [0.056, -0.046],
          [0.057, -0.02],
          [0.055, 0.012],
          [0.049, 0.022],
        ],
        highDetail ? 16 : 12,
      ),
    );
    const strap = new THREE.Mesh(cuffGeo, gloveCuffMat);
    strap.scale.set(1.06, 1.0, 0.84);
    g.add(strap);

    if (highDetail) {
      // Contoured wrap-around leather Velcro strap belt + beveled strap tongue + brushed steel D-ring
      const strapBelt = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.0585, 0.0585, 0.044, 16, 1, false, -Math.PI * 0.42, Math.PI * 1.48)),
        gloveCuffMat,
      );
      strapBelt.position.set(0, -0.022, 0.002);
      strapBelt.scale.set(1.05, 1.0, 0.86);
      strapBelt.rotation.y = side * 0.3;
      g.add(strapBelt);

      const strapTongue = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.0595, 0.0595, 0.038, 12, 1, false, -0.45, 0.9)),
        gloveTrimMat,
      );
      strapTongue.position.set(0, -0.022, 0.004);
      strapTongue.scale.set(1.05, 1.0, 0.86);
      g.add(strapTongue);

      if (buckleMetalMat) {
        const dRing = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.015, 0.0034, 6, 12)),
          buckleMetalMat,
        );
        dRing.position.set(-side * 0.056, -0.022, 0.022);
        dRing.rotation.y = Math.PI / 2;
        g.add(dRing);
      }
    }

    // Sculpted contoured dorsal leather foam cushion + curved striking knuckle dome
    const padMain = new THREE.Mesh(trackGeo(createSculptedMmaGlovePadGeometry()), gloveMat);
    g.add(padMain);

    // Inner leather side gusset trim bridging palm cutaway & dorsal shield
    const gusset = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.014, 0.068, 6, 10)),
      gloveTrimMat,
    );
    gusset.position.set(-side * 0.047, -0.088, 0.006);
    gusset.rotation.z = side * 0.08;
    g.add(gusset);

    if (highDetail && crestMat) {
      // Slightly curved embossed leather dorsal crest patch flush on pad surface
      const crestGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.032, 16, 1, true, -0.32, 0.64);
      const crestPlate = new THREE.Mesh(trackGeo(crestGeo), crestMat);
      crestPlate.position.set(0, -0.082, -0.035);
      crestPlate.rotation.x = 0.08;
      g.add(crestPlate);
    }

    if (highDetail) {
      // Ergonomic stitched leather finger loops + articulated 2-joint phalanx fingers with curved nails
      const fingerRadii = [0.0106, 0.0112, 0.0103, 0.0091];
      const fingerProxLens = [0.031, 0.035, 0.032, 0.025];
      const fingerDistLens = [0.023, 0.026, 0.024, 0.019];
      for (let f = 0; f < 4; f++) {
        const fx = side * (-0.034 + f * 0.023);
        const stallLoop = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.0132, 0.0048, 8, 16)),
          gloveMat,
        );
        stallLoop.position.set(fx, -0.146, 0.014);
        stallLoop.rotation.x = Math.PI / 2.15;
        g.add(stallLoop);

        const pipGroup = new THREE.Group();
        pipGroup.position.set(fx, -0.146, 0.011);
        pipGroup.rotation.x = 0.72;
        g.add(pipGroup);

        const rProx = fingerRadii[f];
        const proxLen = fingerProxLens[f];
        const prox = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(rProx, proxLen)),
          skinMat,
        );
        pipGroup.add(prox);

        const dipGroup = new THREE.Group();
        dipGroup.position.set(0, -proxLen * 0.96, 0);
        dipGroup.rotation.x = 0.75;
        pipGroup.add(dipGroup);

        const distLen = fingerDistLens[f];
        const dist = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(rProx * 0.87, distLen)),
          innerSkinMat,
        );
        dipGroup.add(dist);

        if (nailMat) {
          const nail = new THREE.Mesh(
            trackGeo(createCurvedNailGeometry(rProx * 1.15, distLen * 0.5)),
            nailMat,
          );
          nail.position.set(0, -distLen * 0.66, rProx * 0.78);
          dipGroup.add(nail);
        }

        fingerPips.push(pipGroup);
        fingerDips.push(dipGroup);
      }

      // Contoured leather-wrapped thumb guard + exposed anatomical thumb tip on medial edge
      thumbJoint.position.set(-side * 0.052, -0.068, 0.016);
      thumbJoint.rotation.set(0.18, side * 0.24, side * 0.52);
      g.add(thumbJoint);

      const thumbPad = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.017, 0.052)),
        gloveTrimMat,
      );
      thumbJoint.add(thumbPad);

      const thumbTip = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.0124, 0.029)),
        innerSkinMat,
      );
      thumbTip.position.set(0, -0.044, -0.004);
      thumbTip.rotation.set(0.28, 0, side * 0.36);
      thumbJoint.add(thumbTip);
    } else {
      for (let f = 0; f < 4; f++) {
        const fx = side * (-0.034 + f * 0.023);
        const finger = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(0.0108, 0.044)),
          skinMat,
        );
        finger.position.set(fx, -0.146, -0.002);
        finger.rotation.x = 0.85;
        g.add(finger);
      }

      const thumb = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.017, 0.054)),
        gloveTrimMat,
      );
      thumb.position.set(-side * 0.052, -0.072, 0.018);
      thumb.rotation.z = side * 0.45;
      thumb.rotation.x = 0.24;
      g.add(thumb);
    }
  } else {
    // Bare sculpted martial artist hand/fist (Kenji & Viktor) — natural wrist, oblique knuckles & anatomical digits
    if (wrapMat) {
      const wristWrap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.045 * fistScale, 0.048 * fistScale, 0.074, highDetail ? 14 : 10)),
        wrapMat,
      );
      wristWrap.position.y = 0.004;
      wristWrap.scale.set(1.06, 1.0, 0.78);
      g.add(wristWrap);
    } else {
      const bareWrist = new THREE.Mesh(
        trackGeo(
          createLatheProfile(
            [
              [0.042 * fistScale, -0.022],
              [0.043 * fistScale, 0.005],
              [0.046 * fistScale, 0.032],
            ],
            highDetail ? 14 : 10,
          ),
        ),
        skinMat,
      );
      bareWrist.scale.set(1.08, 1.0, 0.75);
      g.add(bareWrist);
    }

    // Subtle palmar heel / thenar musculature contrast on inner surface
    const palmHeel = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.04 * fistScale, highDetail ? 10 : 8, highDetail ? 8 : 6)),
      innerSkinMat,
    );
    palmHeel.scale.set(0.95, 1.08, 0.42);
    palmHeel.position.set(side * 0.012 * fistScale, -0.068, -0.011 * fistScale);
    g.add(palmHeel);

    if (highDetail) {
      // Staggered bony MCP knuckle heads + anatomical 2-joint phalanx fingers & curved oval keratin nails
      const fingerRadii = [0.011, 0.0116, 0.0107, 0.0092];
      const fingerProxLens = [0.039, 0.044, 0.04, 0.031];
      const fingerDistLens = [0.024, 0.028, 0.025, 0.02];
      const knuckleYOffsets = [-0.114, -0.119, -0.114, -0.105];

      for (let f = 0; f < 4; f++) {
        const fx = side * (-0.035 + f * 0.0235) * fistScale;
        const ky = knuckleYOffsets[f] * fistScale;
        const rProx = fingerRadii[f] * fistScale;
        const proxLen = fingerProxLens[f] * fistScale;
        const distLen = fingerDistLens[f] * fistScale;

        const knuckle = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(rProx * 1.18, 12, 10)),
          skinMat,
        );
        knuckle.scale.set(1.0, 0.92, 0.88);
        knuckle.position.set(fx, ky, 0.016 * fistScale);
        g.add(knuckle);

        const pipGroup = new THREE.Group();
        pipGroup.position.set(fx, ky - 0.003, 0.009 * fistScale);
        pipGroup.rotation.x = 1.02;
        g.add(pipGroup);

        const prox = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(rProx, proxLen)),
          skinMat,
        );
        pipGroup.add(prox);

        const dipGroup = new THREE.Group();
        dipGroup.position.set(0, -proxLen * 0.96, 0);
        dipGroup.rotation.x = 0.92;
        pipGroup.add(dipGroup);

        const dist = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(rProx * 0.86, distLen)),
          innerSkinMat,
        );
        dipGroup.add(dist);

        if (nailMat) {
          const nail = new THREE.Mesh(
            trackGeo(createCurvedNailGeometry(rProx * 1.12, distLen * 0.48)),
            nailMat,
          );
          nail.position.set(0, -distLen * 0.65, rProx * 0.78);
          dipGroup.add(nail);
        }

        fingerPips.push(pipGroup);
        fingerDips.push(dipGroup);
      }

      // Contoured thenar muscle eminence + 2-joint anatomical thumb on true medial edge (-side * X)
      const thenar = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.025 * fistScale, 14, 10)),
        innerSkinMat,
      );
      thenar.scale.set(0.84, 1.32, 0.64);
      thenar.position.set(-side * 0.04 * fistScale, -0.064, 0.003);
      g.add(thenar);

      thumbJoint.position.set(-side * 0.05 * fistScale, -0.08, 0.008);
      thumbJoint.rotation.set(0.22, side * 0.22, side * 0.58);
      g.add(thumbJoint);

      const thumbProx = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.0132 * fistScale, 0.036 * fistScale)),
        skinMat,
      );
      thumbJoint.add(thumbProx);

      const thumbDist = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.0112 * fistScale, 0.027 * fistScale)),
        innerSkinMat,
      );
      thumbDist.position.set(0, -0.034 * fistScale, -0.003 * fistScale);
      thumbDist.rotation.set(0.32, 0, side * 0.42);
      thumbJoint.add(thumbDist);

      if (nailMat) {
        const thumbNail = new THREE.Mesh(
          trackGeo(createCurvedNailGeometry(0.012 * fistScale, 0.013 * fistScale)),
          nailMat,
        );
        thumbNail.position.set(0, -0.018 * fistScale, 0.0094 * fistScale);
        thumbDist.add(thumbNail);
      }
    } else {
      for (let f = 0; f < 4; f++) {
        const fx = side * (-0.033 + f * 0.0225) * fistScale;
        const finger = new THREE.Mesh(
          trackGeo(createSculptedPhalanxGeometry(0.0115 * fistScale, 0.048 * fistScale)),
          skinMat,
        );
        finger.position.set(fx, -0.114 * fistScale, 0.012);
        finger.rotation.x = 1.14;
        g.add(finger);
      }

      const thumb = new THREE.Mesh(
        trackGeo(createSculptedPhalanxGeometry(0.0135 * fistScale, 0.048 * fistScale)),
        skinMat,
      );
      thumb.position.set(-side * 0.045 * fistScale, -0.082 * fistScale, 0.018);
      thumb.rotation.z = side * 0.72;
      thumb.rotation.x = 0.34;
      g.add(thumb);
    }
  }

  return { group: g, fingerPips, fingerDips, thumbJoint };
}

/**
 * Builds an anatomically sculpted bare foot (heel, arch, dorsal instep, metatarsal pad & 5 angled toes).
 */
function buildSculptedBareFoot(
  side: -1 | 1,
  skinMat: THREE.Material,
  nailMat: THREE.Material | undefined,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  highDetail: boolean,
): THREE.Group {
  const foot = new THREE.Group();

  // Heel / calcaneus
  const heel = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.042, highDetail ? 12 : 8, highDetail ? 10 : 8)),
    skinMat,
  );
  heel.scale.set(0.92, 0.82, 1.15);
  heel.position.set(0, 0.008, -0.042);
  foot.add(heel);

  // Midfoot dorsal arch + bridge
  const bridge = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.04, 0.115, highDetail ? 6 : 4, highDetail ? 10 : 8)),
    skinMat,
  );
  bridge.rotation.x = Math.PI / 2 - 0.12;
  bridge.scale.set(1.12, 1.0, 0.62);
  bridge.position.set(0, -0.002, 0.028);
  foot.add(bridge);

  // Forefoot metatarsal ball pad
  const ball = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.044, highDetail ? 12 : 8, 8)),
    skinMat,
  );
  ball.scale.set(1.14, 0.56, 0.92);
  ball.position.set(0, -0.015, 0.094);
  foot.add(ball);

  // 5 Individually sculpted tapering toes with curved oval toenails (big toe on medial side: -side * x)
  const toeCount = highDetail ? 5 : 3;
  for (let i = 0; i < toeCount; i++) {
    const frac = i / Math.max(1, toeCount - 1);
    const tx = -side * (-0.032 + frac * 0.068);
    const radius = THREE.MathUtils.lerp(0.0132, 0.008, frac);
    const len = THREE.MathUtils.lerp(0.038, 0.022, frac);
    const tz = 0.132 - frac * 0.022;

    const toe = new THREE.Mesh(
      trackGeo(createSculptedPhalanxGeometry(radius, len)),
      skinMat,
    );
    toe.rotation.x = -Math.PI / 2 + 0.08;
    toe.rotation.y = side * (frac - 0.2) * 0.08;
    toe.position.set(tx, -0.016, tz - len * 0.35);
    foot.add(toe);

    if (highDetail && nailMat) {
      const nail = new THREE.Mesh(
        trackGeo(createCurvedNailGeometry(radius * 1.18, radius * 1.2)),
        nailMat,
      );
      nail.rotation.x = -Math.PI / 2;
      nail.position.set(tx, -0.005, tz + len * 0.44);
      foot.add(nail);
    }
  }

  return foot;
}

export function createFighterRig(
  config: CharacterConfig,
  teamColorHex: number,
  shadowTexture: THREE.Texture,
  maxAnisotropy: number,
  options?: FighterRigOptions,
): FighterRig {
  const role: TownUnitRole = options?.role ?? 'master';
  const effectivePantsColor = options?.pantsColorOverride ?? config.pantsColor;
  const effectivePantsAccent = options?.pantsAccentOverride ?? config.pantsAccent;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const mapSets: PBRMapSet[] = [];
  const extraTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // High-resolution procedural PBR maps + true Sobel tangent-space normalMaps
  const skinMaps = createSkinPBRMaps(config.skinColor, maxAnisotropy);
  const torsoAlbedo = createTorsoShadingMap(config, maxAnisotropy);
  const faceAlbedo = createPortraitFaceTexture(config, maxAnisotropy);
  const pantsMaps = createFabricPBRMaps(
    role === 'healer' ? 0xf1f5f9 : effectivePantsColor,
    role === 'healer' ? 0x10b981 : effectivePantsAccent,
    maxAnisotropy,
    {
      withKneePanels: config.id === 'middle_eastern' && role !== 'healer',
    },
  );
  const beltMaps = createFabricPBRMaps(config.beltColor, 0x090a0c, maxAnisotropy);
  const gloveMaps = createLeatherPBRMaps(config.gloveColor, maxAnisotropy);
  const wrapMaps = createWristWrapPBRMaps(0xe7e2d8, effectivePantsAccent, maxAnisotropy);
  mapSets.push(skinMaps, pantsMaps, beltMaps, gloveMaps, wrapMaps);
  extraTextures.push(torsoAlbedo, faceAlbedo);

  const faceSkinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: faceAlbedo,
      normalMap: skinMaps.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.8,
      metalness: 0.0,
      envMapIntensity: 0.24,
    }),
  );

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skinMaps.map,
      normalMap: skinMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );

  const torsoSkinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: torsoAlbedo,
      normalMap: skinMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.8,
      metalness: 0.0,
      envMapIntensity: 0.24,
    }),
  );

  const pantsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pantsMaps.map,
      normalMap: pantsMaps.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: pantsMaps.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const pantsAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.pantsAccent,
      normalMap: pantsMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.86,
      metalness: 0.02,
    }),
  );

  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.hairColor,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );

  const beltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: beltMaps.map,
      normalMap: beltMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.84,
      metalness: 0.0,
    }),
  );

  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gloveMaps.map,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: gloveMaps.roughnessMap,
      roughness: 0.6,
      metalness: 0.02,
      envMapIntensity: 0.32,
    }),
  );

  const gloveCuffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.gloveCuffColor,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.38,
    }),
  );

  const gloveInnerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.id === 'african' ? 0x767066 : 0x26221e,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.55,
      metalness: 0.04,
    }),
  );

  const wrapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wrapMaps.map,
      normalMap: wrapMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: wrapMaps.roughnessMap,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );

  // Portrait-accurate body measurement tuning calibrated to 1.78m GLB height
  const shoulderW =
    config.id === 'western'
      ? 0.282
      : config.id === 'middle_eastern'
        ? 0.274
        : config.id === 'african'
          ? 0.27
          : 0.246;
  const legBulk =
    config.id === 'asian'
      ? 1.07
      : config.id === 'african'
        ? 0.95
        : config.id === 'western'
          ? 1.06
          : 1.04;

  const root = new THREE.Group();

  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.48, 1.48));
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  const ringGeo = trackGeo(new THREE.RingGeometry(0.54, 0.64, 36));
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: teamColorHex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const teamRing = new THREE.Mesh(ringGeo, ringMat);
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 0.022;
  root.add(teamRing);

  const bodyPivot = new THREE.Group();
  if (options?.scaleOverride && options.scaleOverride !== 1) {
    bodyPivot.scale.setScalar(options.scaleOverride);
  }
  root.add(bodyPivot);

  const proceduralGroup = new THREE.Group();
  proceduralGroup.scale.set(...config.buildScale);
  bodyPivot.add(proceduralGroup);

  const glbInstance = options?.skipGlb
    ? null
    : options?.useMinionGlb
      ? instantiateMinionGlb(config.id)
      : instantiateCharacterGlb(config.id);
  if (glbInstance) {
    proceduralGroup.visible = false;
    bodyPivot.add(glbInstance.group);
  }

  // Sculpted Gi Pelvis & Hips (aligned for 1.78m total stature matching GLBs)
  const pelvisGeo = trackGeo(
    createLatheProfile(
      [
        [0.138, 0.74],
        [0.198, 0.81],
        [0.196, 0.9],
        [0.178, 0.97],
        [0.168, 0.99],
      ],
      22,
    ),
  );
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.scale.set(1.04, 1, 0.84);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  proceduralGroup.add(pelvis);

  const waistBand = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.182, 0.032, 8, 20)),
    config.hasBelt ? beltMat : pantsAccentMat,
  );
  waistBand.rotation.x = Math.PI / 2;
  waistBand.scale.set(1.04, 0.85, 1);
  waistBand.position.y = 0.975;
  proceduralGroup.add(waistBand);

  if (config.hasBelt) {
    const knot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.072, 0.068)), beltMat);
    knot.position.set(0, 0.968, 0.168);
    proceduralGroup.add(knot);

    const isDiagonal = config.id === 'middle_eastern';
    const tailAngle = isDiagonal ? 0.56 : 0.11;
    const tailOffsetX = isDiagonal ? 0.132 : 0.058;
    const tailY = isDiagonal ? 0.85 : 0.805;

    const tailL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.34, 0.018)), beltMat);
    tailL.position.set(-tailOffsetX, tailY, 0.174);
    tailL.rotation.set(-0.1, 0.08, tailAngle);
    proceduralGroup.add(tailL);

    const tailR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.32, 0.018)), beltMat);
    tailR.position.set(tailOffsetX, tailY, 0.174);
    tailR.rotation.set(-0.08, -0.08, -tailAngle);
    proceduralGroup.add(tailR);
  } else {
    // Drawstring Kung Fu / Karate waistband + hanging ties (matches Kenji orange & Viktor crimson pants)
    const drawCord = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.178, 0.012, 8, 24)),
      pantsAccentMat,
    );
    drawCord.rotation.x = Math.PI / 2;
    drawCord.scale.set(1.04, 0.85, 1);
    drawCord.position.y = 0.996;
    proceduralGroup.add(drawCord);

    [-1, 1].forEach((side) => {
      const lace = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.008, 0.11, 4, 8)),
        pantsAccentMat,
      );
      lace.position.set(side * 0.024, 0.92, 0.168);
      lace.rotation.set(-0.12, 0, side * 0.18);
      proceduralGroup.add(lace);
    });
  }

  // Continuous Vertex-Sculpted Anatomical Torso Group pivoted at waist
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.96;
  proceduralGroup.add(torsoGroup);

  const torsoGeo = trackGeo(createSculptedTorsoGeometry(config));
  const torsoCore = new THREE.Mesh(torsoGeo, torsoSkinMat);
  torsoCore.castShadow = true;
  torsoCore.receiveShadow = true;
  torsoGroup.add(torsoCore);

  const neckGeo = trackGeo(
    createLatheProfile(
      [
        [0.086, 0.0],
        [0.072, 0.055],
        [0.069, 0.12],
      ],
      16,
    ),
  );
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 0.48, 0.008);
  neck.castShadow = true;
  torsoGroup.add(neck);

  // Portrait-Accurate Sculpted Head Group (unmirrored UVs + sculpted nose/jaw/cheekbones/brows)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.57, 0.012);
  torsoGroup.add(headGroup);

  const craniumGeo = trackGeo(createSculptedHeadGeometry(config));
  const cranium = new THREE.Mesh(craniumGeo, faceSkinMat);
  cranium.position.set(0, 0.118, 0);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  headGroup.add(cranium);

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.023, 12, 10)), skinMat);
    ear.position.set(side * 0.104, 0.116, -0.006);
    ear.scale.set(0.42, 1.15, 0.72);
    headGroup.add(ear);
  });

  if (config.hairStyle === 'full') {
    // Kenji: Straight dark layered hair + angled forehead bangs & sideburns
    const hairCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.119, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6)),
      hairMat,
    );
    hairCap.position.set(0, 0.138, -0.008);
    hairCap.scale.set(0.92, 1.06, 1.05);
    headGroup.add(hairCap);

    for (let b = -2; b <= 2; b++) {
      const lock = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.022, 0.056, 5)),
        hairMat,
      );
      lock.position.set(b * 0.026, 0.19, 0.098 - Math.abs(b) * 0.01);
      lock.rotation.set(Math.PI - 0.35, 0, b * 0.12);
      headGroup.add(lock);
    }

    [-1, 1].forEach((side) => {
      const sideburn = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.018, 0.058, 0.036)),
        hairMat,
      );
      sideburn.position.set(side * 0.098, 0.124, 0.026);
      headGroup.add(sideburn);
    });
  } else if (config.hairStyle === 'fade') {
    // Kofi: Tight cropped clean dark fade hairline closely hugging skull
    const hairTop = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.114, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.44)),
      hairMat,
    );
    hairTop.position.set(0, 0.146, -0.004);
    hairTop.scale.set(0.88, 1.0, 1.0);
    headGroup.add(hairTop);
  } else if (config.hairStyle === 'short_blonde') {
    // Viktor: Textured sandy-blonde short crop
    const hairTop = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.119, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      hairMat,
    );
    hairTop.position.set(0, 0.144, -0.006);
    hairTop.scale.set(0.92, 1.04, 1.04);
    headGroup.add(hairTop);
  } else if (config.hairStyle === 'bald_beard') {
    // Tariq: Clean bald dome + sculpted full dark jaw beard, chin goatee & mustache
    const jawBeard = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.094, 0.072, 0.068, 18, 1, false, -Math.PI * 0.52, Math.PI * 1.04)),
      hairMat,
    );
    jawBeard.position.set(0, 0.046, 0.026);
    jawBeard.scale.set(0.94, 1.0, 1.02);
    headGroup.add(jawBeard);

    const chinBeard = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.046, 14, 10)), hairMat);
    chinBeard.scale.set(1.15, 0.85, 0.85);
    chinBeard.position.set(0, 0.02, 0.072);
    headGroup.add(chinBeard);

    const mustache = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0095, 0.044, 6, 8)), hairMat);
    mustache.rotation.z = Math.PI / 2;
    mustache.position.set(0, 0.072, 0.11);
    headGroup.add(mustache);
  }

  // Distinct Town role silhouettes & uniform overlays (all students/guards wear Master's pants color)
  if (role === 'healer') {
    // Lady Hospital Healer: white clinic robe, emerald/red medical cross sash, hair bun & soft aura
    headGroup.scale.setScalar(0.95);
    const bun = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 12, 10)), hairMat);
    bun.position.set(0, 0.17, -0.105);
    headGroup.add(bun);

    const robeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72, metalness: 0.02 }),
    );
    const coat = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.185, 0.245, 0.62, 16)), robeMat);
    coat.position.set(0, 0.26, 0);
    coat.castShadow = true;
    torsoGroup.add(coat);

    const crossMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.22,
        roughness: 0.48,
      }),
    );
    const crossH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.036, 0.02)), crossMat);
    crossH.position.set(0, 0.36, 0.175);
    const crossV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.12, 0.02)), crossMat);
    crossV.position.set(0, 0.36, 0.175);
    torsoGroup.add(crossH, crossV);

    const healAura = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.76, 0.92, 32)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    healAura.rotation.x = -Math.PI / 2;
    healAura.position.y = 0.032;
    root.add(healAura);
  } else if (role === 'guard') {
    // Hospital Security Guard man: dark navy tactical vest, badge, epaulettes & cap + master pants
    const vestMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.68, metalness: 0.16 }),
    );
    const badgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.85 }),
    );
    const vest = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.215, 0.19, 0.44, 16)), vestMat);
    vest.position.set(0, 0.31, 0);
    vest.scale.set(1.06, 1, 0.82);
    vest.castShadow = true;
    torsoGroup.add(vest);

    const badge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.06, 0.02)), badgeMat);
    badge.position.set(-0.08, 0.38, 0.165);
    torsoGroup.add(badge);

    [-0.19, 0.19].forEach((ex) => {
      const ep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.025, 0.08)), badgeMat);
      ep.position.set(ex, 0.51, 0);
      torsoGroup.add(ep);
    });

    const capCrown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.118, 0.122, 0.085, 16)), vestMat);
    capCrown.position.set(0, 0.205, 0);
    const capBrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.018, 0.095)), vestMat);
    capBrim.position.set(0, 0.168, 0.115);
    headGroup.add(capCrown, capBrim);
  } else if (role === 'attacker' || role === 'defender') {
    // Dojo student headband matching the master's pants color (plus slightly larger kid head proportion for defender)
    if (role === 'defender') {
      headGroup.scale.setScalar(1.16);
    }
    const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.114, 0.016, 8, 20)), pantsMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0.162, 0.004);
    headGroup.add(band);
  }

  // Sculpted Anatomical Arms
  const upperArmGeo = trackGeo(
    createLatheProfile(
      [
        [0.052, -0.28],
        [0.068, -0.19],
        [0.077, -0.11],
        [0.072, -0.04],
        [0.062, 0.0],
      ],
      16,
    ),
  );
  const forearmGeo = trackGeo(
    createLatheProfile(
      [
        [0.041, -0.24],
        [0.05, -0.16],
        [0.061, -0.07],
        [0.054, 0.0],
      ],
      16,
    ),
  );

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * shoulderW, 0.43, 0);
    torsoGroup.add(shoulder);

    const deltoid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.094, 16, 14)), skinMat);
    deltoid.scale.set(1.0, 1.12, 0.94);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(upperArmGeo, skinMat);
    upperArm.castShadow = true;
    upperArm.receiveShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.05, 12, 10)), skinMat);
    elbow.add(elbowJoint);

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.castShadow = true;
    forearm.receiveShadow = true;
    elbow.add(forearm);

    const handHandles = buildHandOrGlove(
      config,
      side,
      skinMat,
      gloveMat,
      gloveCuffMat,
      trackGeo,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      gloveInnerMat,
    );
    handHandles.group.position.y = -0.235;
    elbow.add(handHandles.group);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // Sculpted Gi Legs & Bare Anatomical Feet (calibrated to 0.00m sole contact)
  const thighGeo = trackGeo(
    createLatheProfile(
      [
        [0.088 * legBulk, -0.4],
        [0.105 * legBulk, -0.26],
        [0.12 * legBulk, -0.13],
        [0.114 * legBulk, 0.0],
      ],
      18,
    ),
  );
  const shinGeo = trackGeo(
    createLatheProfile(
      [
        [0.068 * legBulk, -0.37],
        [0.082 * legBulk, -0.25],
        [0.095 * legBulk, -0.12],
        [0.086 * legBulk, 0.0],
      ],
      18,
    ),
  );

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.126, 0.82, 0);
    proceduralGroup.add(hip);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);

    const kneeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.084 * legBulk, 14, 12)), pantsMat);
    knee.add(kneeCap);

    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.castShadow = true;
    shin.receiveShadow = true;
    knee.add(shin);

    if (config.id === 'middle_eastern') {
      // Ribbed elastic ankle cuff matching Tariq's portrait
      const cuff = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.068, 0.062, 0.055, 16)),
        pantsAccentMat,
      );
      cuff.position.y = -0.355;
      knee.add(cuff);
    } else {
      const ankleCuff = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.07 * legBulk, 0.015, 10, 18)),
        pantsMat,
      );
      ankleCuff.rotation.x = Math.PI / 2;
      ankleCuff.position.y = -0.355;
      knee.add(ankleCuff);
    }

    const ankle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.048, 0.055, 12)), skinMat);
    ankle.position.y = -0.38;
    knee.add(ankle);

    const foot = buildSculptedBareFoot(side, skinMat, undefined, trackGeo, false);
    foot.position.set(0, -0.405, 0.01);
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  const shieldGeo = trackGeo(
    new THREE.SphereGeometry(0.9, 20, 14, -Math.PI * 0.45, Math.PI * 0.9, Math.PI * 0.18, Math.PI * 0.62),
  );
  const shieldMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const shieldAura = new THREE.Mesh(shieldGeo, shieldMat);
  shieldAura.position.set(0, 1.15, 0.15);
  shieldAura.rotation.y = -Math.PI / 2;
  bodyPivot.add(shieldAura);

  return {
    root,
    bodyPivot,
    proceduralGroup,
    glbInstance,
    torsoGroup,
    headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    contactShadow,
    teamRing,
    shieldAura,
    skinMaterial: skinMat,
    pantsMaterial: pantsMat,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      mapSets.forEach((ms) => ms.dispose());
      extraTextures.forEach((t) => t.dispose());
      if (glbInstance) {
        glbInstance.hitFlashMaterials.forEach((rec) => rec.mat.dispose());
      }
    },
  };
}

/**
 * Hyper-Realistic First-Person Viewmodel Rig:
 * Full anatomical multi-joint Upper Arm -> Elbow -> Muscular Forearm -> Wrist -> Articulated Hand/MMA Glove,
 * plus Hip -> Gi Thigh -> Knee -> Muscular Calf/Ankle Wrap -> Sculpted Bare Foot with 5 Toes.
 */
export function createFirstPersonRig(
  config: CharacterConfig,
  maxAnisotropy: number,
): FirstPersonRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const mapSets: PBRMapSet[] = [];
  const extraTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const glbPalette = getCharacterGlbPalette(config.id);
  // Always preserve authentic character skin tone (black/white/brown/beige) on hands, arms, and bare feet
  const skinColorHex = config.skinColor;
  const armColorHex = config.skinColor;
  const palmTargetHex = config.id === 'african' ? 0x8d5f49 : config.id === 'middle_eastern' ? 0xc89371 : 0xf4cfc0;
  const palmLerpAmt = config.id === 'african' ? 0.56 : config.id === 'middle_eastern' ? 0.42 : 0.25;
  const palmColorHex = new THREE.Color(skinColorHex).lerp(new THREE.Color(palmTargetHex), palmLerpAmt).getHex();
  const gloveColorHex = glbPalette ? glbPalette.gloveHex : config.gloveColor;
  const cuffColorHex = glbPalette ? glbPalette.cuffHex : config.gloveCuffColor;
  const pantsColorHex = glbPalette ? glbPalette.pantsHex : config.pantsColor;
  const accentColorHex = glbPalette ? glbPalette.accentHex : config.pantsAccent;
  const footColorHex = config.skinColor;
  const accentCssHex = `#${accentColorHex.toString(16).padStart(6, '0')}`;

  const skinMaps = createSkinPBRMaps(skinColorHex, maxAnisotropy);
  const palmMaps = createSkinPBRMaps(palmColorHex, maxAnisotropy);
  const pantsMaps = createFabricPBRMaps(pantsColorHex, accentColorHex, maxAnisotropy);
  const gloveMaps = createLeatherPBRMaps(gloveColorHex, maxAnisotropy);
  const wrapMaps = createWristWrapPBRMaps(0xeae5db, accentColorHex, maxAnisotropy);
  const crestTex = createGloveCrestTexture(
    gloveColorHex,
    glbPalette ? accentCssHex : config.id === 'african' ? '#f8fafc' : '#f59e0b',
    '4 OZ PRO MMA',
    maxAnisotropy,
  );
  mapSets.push(skinMaps, palmMaps, pantsMaps, gloveMaps, wrapMaps);
  extraTextures.push(crestTex);

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skinMaps.map,
      normalMap: skinMaps.normalMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );

  const palmSkinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: palmMaps.map,
      normalMap: palmMaps.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: palmMaps.roughnessMap,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
  );

  const armMat = skinMat;
  const footMat = skinMat;

  const nailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palmColorHex).lerp(new THREE.Color(0xead0c3), 0.48),
      roughness: 0.46,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );

  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gloveMaps.map,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: gloveMaps.roughnessMap,
      roughness: 0.7,
      metalness: 0.02,
      envMapIntensity: 0.28,
    }),
  );

  const gloveCuffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cuffColorHex,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: gloveMaps.roughnessMap,
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.25,
    }),
  );

  const wrapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wrapMaps.map,
      normalMap: wrapMaps.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: wrapMaps.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const buckleMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.25,
      metalness: 0.85,
    }),
  );

  const crestMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: crestTex,
      roughness: 0.36,
      metalness: 0.15,
    }),
  );

  const gloveInnerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.id === 'african' ? 0x767066 : 0x26221e,
      normalMap: gloveMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.58,
      metalness: 0.04,
    }),
  );

  const pantsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pantsMaps.map,
      normalMap: pantsMaps.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: pantsMaps.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
    }),
  );

  const pantsAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: accentColorHex,
      normalMap: pantsMaps.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.85,
      metalness: 0.02,
    }),
  );

  const root = new THREE.Group();

  // Contoured anatomical upper arm (bicep/tricep swell) & forearm (brachioradialis taper toward wrist)
  const fpUpperArmGeo = trackGeo(
    createLatheProfile(
      [
        [0.062, -0.3],
        [0.077, -0.2],
        [0.087, -0.11],
        [0.079, -0.02],
        [0.072, 0.05],
      ],
      14,
    ),
  );

  const fpForearmGeo = trackGeo(
    createLatheProfile(
      [
        [0.043, -0.27],
        [0.051, -0.19],
        [0.066, -0.1],
        [0.069, -0.02],
        [0.06, 0.04],
      ],
      16,
    ),
  );

  const buildFPArm = (fpsSide: -1 | 1): FirstPersonArmParts => {
    // Screen-left arm (fpsSide=-1) needs left hand chirality (+1); screen-right (fpsSide=+1) needs right hand (-1)
    const handChirality = (-fpsSide) as -1 | 1;
    const armRoot = new THREE.Group();
    const shoulderPivot = new THREE.Group();
    armRoot.add(shoulderPivot);

    const deltoid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.088, 12, 10)), armMat);
    deltoid.scale.set(1.0, 1.12, 0.96);
    shoulderPivot.add(deltoid);

    const upperArm = new THREE.Mesh(fpUpperArmGeo, armMat);
    upperArm.rotation.x = Math.PI / 2;
    upperArm.scale.set(0.95, 1.0, 1.06);
    shoulderPivot.add(upperArm);

    // Elbow pivot at distal end of upper arm (-Z is forward in camera space)
    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, 0, -0.29);
    shoulderPivot.add(elbowPivot);

    const elbowCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.059, 12, 10)), armMat);
    elbowCap.scale.set(0.95, 1.02, 1.05);
    elbowPivot.add(elbowCap);

    const forearm = new THREE.Mesh(fpForearmGeo, armMat);
    forearm.rotation.x = Math.PI / 2;
    forearm.scale.set(0.9, 1.0, 1.1);
    elbowPivot.add(forearm);

    // Forearm brachioradialis muscle ridge + ulnar wrist bump for realistic close-up anatomy
    const radialRidge = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.023, 0.145, 4, 8)),
      armMat,
    );
    radialRidge.rotation.x = Math.PI / 2;
    radialRidge.position.set(fpsSide * 0.026, 0.017, -0.105);
    elbowPivot.add(radialRidge);

    const wristPivot = new THREE.Group();
    wristPivot.position.set(0, 0, -0.265);
    elbowPivot.add(wristPivot);

    const handHandles = buildHandOrGlove(
      config,
      handChirality,
      skinMat,
      gloveMat,
      gloveCuffMat,
      trackGeo,
      true,
      config.hasGloves ? wrapMat : undefined,
      buckleMetalMat,
      crestMat,
      nailMat,
      palmSkinMat,
      gloveInnerMat,
    );
    // Rotate hand so fingers extend forward (-Z), dorsal knuckles & nails face UP (+Y),
    // palms face DOWN (-Y), and thumbs sit cleanly MEDIAL (facing chest center)
    handHandles.group.rotation.set(-Math.PI / 2, Math.PI, 0, 'YXZ');
    handHandles.group.position.set(0, 0, 0.012);
    wristPivot.add(handHandles.group);

    return {
      root: armRoot,
      shoulderPivot,
      elbowPivot,
      wristPivot,
      fingerPips: handHandles.fingerPips,
      fingerDips: handHandles.fingerDips,
      thumbJoint: handHandles.thumbJoint,
    };
  };

  const leftArm = buildFPArm(-1);
  const rightArm = buildFPArm(1);
  root.add(leftArm.root, rightArm.root);

  // Full anatomical First-Person Gi Legs + Muscular Calves + Sculpted Bare Feet
  const fpThighGeo = trackGeo(
    createLatheProfile(
      [
        [0.095, -0.44],
        [0.114, -0.28],
        [0.132, -0.12],
        [0.128, 0.04],
      ],
      14,
    ),
  );
  const fpShinPantsGeo = trackGeo(
    createLatheProfile(
      [
        [0.076, -0.34],
        [0.088, -0.22],
        [0.102, -0.1],
        [0.092, 0.0],
      ],
      14,
    ),
  );
  const fpCalfSkinGeo = trackGeo(
    createLatheProfile(
      [
        [0.046, -0.43],
        [0.054, -0.34],
        [0.068, -0.22],
        [0.066, -0.12],
      ],
      12,
    ),
  );

  const buildFPLeg = (side: -1 | 1): FirstPersonLegParts => {
    const legRoot = new THREE.Group();
    const hipPivot = new THREE.Group();
    legRoot.add(hipPivot);

    // Gi Thigh extends downward (-Y) or forward when kicked
    const thigh = new THREE.Mesh(fpThighGeo, pantsMat);
    thigh.scale.set(1.0, 1.0, 1.06);
    hipPivot.add(thigh);

    // Knee fold pleat rings on martial arts pants
    for (let k = 0; k < 2; k++) {
      const fold = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.089 - k * 0.005, 0.012, 8, 18)),
        pantsMat,
      );
      fold.rotation.x = Math.PI / 2;
      fold.position.y = -0.38 - k * 0.036;
      hipPivot.add(fold);
    }

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.44, 0);
    hipPivot.add(kneePivot);

    const kneeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 16, 12)), pantsMat);
    kneePivot.add(kneeCap);

    const shinPants = new THREE.Mesh(fpShinPantsGeo, pantsMat);
    kneePivot.add(shinPants);

    const cuffTrim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.077, 0.017, 10, 20)),
      pantsAccentMat,
    );
    cuffTrim.rotation.x = Math.PI / 2;
    cuffTrim.position.y = -0.335;
    kneePivot.add(cuffTrim);

    const calfSkin = new THREE.Mesh(fpCalfSkinGeo, skinMat);
    kneePivot.add(calfSkin);

    // Athletic cotton Muay Thai ankle support wrap
    const ankleWrap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.048, 0.075, 18)),
      wrapMat,
    );
    ankleWrap.position.y = -0.405;
    kneePivot.add(ankleWrap);

    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, -0.445, 0.012);
    kneePivot.add(anklePivot);

    const foot = buildSculptedBareFoot(side, footMat, nailMat, trackGeo, true);
    anklePivot.add(foot);

    return {
      root: legRoot,
      hipPivot,
      kneePivot,
      anklePivot,
    };
  };

  const leftLeg = buildFPLeg(-1);
  const rightLeg = buildFPLeg(1);
  leftLeg.root.visible = false;
  rightLeg.root.visible = false;
  root.add(leftLeg.root, rightLeg.root);

  const shieldArc = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.1, 0.65)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
      }),
    ),
  );
  shieldArc.position.set(0, 0, -0.45);
  root.add(shieldArc);

  return {
    root,
    leftArmGroup: leftArm.root,
    rightArmGroup: rightArm.root,
    kickLegGroup: rightLeg.root,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    shieldArc,
    skinMaterial: skinMat,
    armMaterial: armMat,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      mapSets.forEach((ms) => ms.dispose());
      extraTextures.forEach((t) => t.dispose());
    },
  };
}

function setHandCurl(arm: FirstPersonArmParts, handChirality: -1 | 1, curlAmt: number): void {
  const pipAngle = THREE.MathUtils.lerp(0.08, 1.42, curlAmt);
  const dipAngle = THREE.MathUtils.lerp(0.06, 1.32, curlAmt);
  for (let i = 0; i < arm.fingerPips.length; i++) {
    arm.fingerPips[i].rotation.x = pipAngle + i * 0.03;
    if (arm.fingerDips[i]) {
      arm.fingerDips[i].rotation.x = dipAngle + i * 0.03;
    }
  }
  // Curl thumb forward (-Z palmward) and sweep across index/middle fingers when making a fist
  arm.thumbJoint.rotation.x = THREE.MathUtils.lerp(-0.18, 0.68, curlAmt);
  arm.thumbJoint.rotation.z = handChirality * THREE.MathUtils.lerp(0.32, 0.92, curlAmt);
}

/**
 * Authentic real-life martial arts First-Person Viewmodel Kinematics:
 * Multi-joint shoulder/elbow/wrist pronation + finger tension + hip/knee/ankle leg articulation
 * + realistic downward pitch leg reveal when glancing at your own feet & stance!
 */
export function animateFirstPersonRig(fp: FirstPersonRig, p: FighterAnimParams): void {
  const {
    state,
    style,
    stateTime,
    stateDuration,
    time,
    moveSpeed,
    hitFlash,
    aimHead,
    fpsPitch = -0.05,
    cameraAspect = 1.6,
    isMobileView = false,
  } = p;
  const isNarrow = cameraAspect < 1.05;
  const isCompact = Boolean(isMobileView) || isNarrow;
  const armScale = isNarrow ? 0.66 : isCompact ? 0.76 : 0.90;
  const aimShiftY = aimHead ? 0.055 : -0.045;

  fp.leftArm.root.scale.setScalar(armScale);
  fp.rightArm.root.scale.setScalar(armScale);
  fp.leftLeg.root.scale.setScalar(armScale);
  fp.rightLeg.root.scale.setScalar(armScale);

  if (hitFlash > 0) {
    const flashHex = state === 'block' ? 0x38bdf8 : 0xff3b2f;
    const intensity = hitFlash * (state === 'block' ? 0.35 : 0.6);
    fp.skinMaterial.emissive.setHex(flashHex);
    fp.skinMaterial.emissiveIntensity = intensity;
    if (fp.armMaterial !== fp.skinMaterial) {
      fp.armMaterial.emissive.setHex(flashHex);
      fp.armMaterial.emissiveIntensity = intensity;
    }
  } else {
    fp.skinMaterial.emissiveIntensity = 0;
    if (fp.armMaterial !== fp.skinMaterial) {
      fp.armMaterial.emissiveIntensity = 0;
    }
  }

  const shieldMat = fp.shieldArc.material as THREE.MeshBasicMaterial;
  shieldMat.opacity = state === 'block' ? 0.14 : 0;

  if (state === 'ko') {
    fp.root.visible = false;
    return;
  }
  fp.root.visible = true;

  const isRunning = state === 'run';
  const isMoving = isRunning || moveSpeed > 0.25;
  const bobFreq = isRunning ? 12.6 : isMoving ? 8.2 : 3.4;
  const bobAmp = (isRunning ? 0.026 : isMoving ? 0.014 : 0.006) * (isCompact ? 0.75 : 1);
  const bobX = Math.cos(time * bobFreq * 0.5) * bobAmp;
  const bobY = Math.abs(Math.sin(time * bobFreq)) * bobAmp;

  // Shoulders sit naturally behind & below the camera lens (z > 0, y < -0.26)
  // Upper arm pitches slightly downward (shX < 0) while elbow flexes upward (elX > 0) into guard
  let lx = -0.24;
  let ly = -0.31;
  let lz = 0.12;
  let lShX = -0.32;
  let lShY = -0.2;
  let lShZ = -0.06;
  let lElX = 0.96;
  let lWrX = 0.04;
  let lWrY = 0.04;
  let lWrZ = 1.15; // Left vertical guard: knuckles out-up, thumb up, palm inward
  let lCurl = 0.85;

  let rx = 0.24;
  let ry = -0.31;
  let rz = 0.14;
  let rShX = -0.32;
  let rShY = 0.2;
  let rShZ = 0.06;
  let rElX = 0.96;
  let rWrX = 0.04;
  let rWrY = -0.04;
  let rWrZ = -1.15; // Right vertical guard: knuckles out-up, thumb up, palm inward
  let rCurl = 0.88;

  if (style === 1) {
    // Muay Thai: high Nak Muay square guard protecting temples/cheekbones, rhythmic bounce
    const bounce = Math.max(0, Math.sin(time * 5.6)) * 0.016;
    lx = -0.22;
    ly = -0.27 + bounce;
    lz = 0.12;
    lShX = -0.2;
    lShY = -0.24;
    lShZ = -0.14;
    lElX = 1.12;
    lWrZ = 1.02;
    lCurl = 0.72;

    rx = 0.22;
    ry = -0.27 + bounce;
    rz = 0.13;
    rShX = -0.2;
    rShY = 0.24;
    rShZ = 0.14;
    rElX = 1.12;
    rWrZ = -1.02;
    rCurl = 0.72;
  } else if (style === 2) {
    // Shaolin Kung Fu: extended lead open spear-palm bridge guard + supinated rear hip palm chamber
    lx = -0.21;
    ly = -0.28;
    lz = 0.18;
    lShX = -0.16;
    lShY = -0.28;
    lShZ = -0.04;
    lElX = 0.52;
    lWrZ = 0.92;
    lCurl = 0.08; // authentic open spear-palm!

    rx = 0.26;
    ry = -0.36;
    rz = 0.27;
    rShX = -0.28;
    rShY = 0.12;
    rShZ = 0.1;
    rElX = 0.78;
    rWrZ = -Math.PI; // supinated palm-UP rear chamber
    rCurl = 0.45;
  } else if (style === 3) {
    // Capoeira: flowing forward-back diagonal Ginga weave centered around the front reticle
    const ginga = Math.sin(time * 4.5);
    const gingaAbs = Math.abs(ginga);
    lx = -0.23 - gingaAbs * 0.015;
    ly = -0.3 + ginga * 0.028;
    lz = 0.12 + ginga * 0.07;
    lShX = -0.28 + ginga * 0.08;
    lShY = -0.22;
    lShZ = -0.16 + ginga * 0.08;
    lElX = 0.88;
    lWrZ = 0.78 + ginga * 0.18;
    lCurl = 0.34;

    rx = 0.23 + gingaAbs * 0.015;
    ry = -0.3 - ginga * 0.028;
    rz = 0.12 - ginga * 0.07;
    rShX = -0.28 - ginga * 0.08;
    rShY = 0.22;
    rShZ = 0.16 + ginga * 0.08;
    rElX = 0.88;
    rWrZ = -0.78 + ginga * 0.18;
    rCurl = 0.34;
  } else {
    // Karate: crisp bladed lead fist + tight supinated Hikite hip-chambered fist
    lx = -0.22;
    ly = -0.3;
    lz = 0.15;
    lShX = -0.24;
    lShY = -0.24;
    lShZ = -0.05;
    lElX = 0.86;
    lWrZ = 1.18;
    lCurl = 0.96;

    rx = 0.27;
    ry = -0.37;
    rz = 0.28;
    rShX = -0.3;
    rShY = 0.1;
    rShZ = 0.12;
    rElX = 0.84;
    rWrZ = -Math.PI; // supinated Hikite palm-up chamber
    rCurl = 1.0;
  }

  if (isRunning && state === 'run') {
    const stride = Math.sin(time * 12.6);
    lx = -0.25;
    ly = -0.32 + stride * 0.04;
    lz = 0.12 - stride * 0.1;
    lShX = -0.26 + stride * 0.24;
    lShY = -0.18;
    lElX = 1.08;
    lWrZ = 1.12;

    rx = 0.25;
    ry = -0.32 - stride * 0.04;
    rz = 0.12 + stride * 0.1;
    rShX = -0.26 - stride * 0.24;
    rShY = 0.18;
    rElX = 1.08;
    rWrZ = -1.12;
  }

  // Keep guard hands tucked cleanly in lower peripheral frame on mobile/portrait screens
  if (isCompact) {
    const guardSpread = isNarrow ? 0.72 : 1.08;
    const guardDrop = isNarrow ? 0.068 : 0.052;
    lx *= guardSpread;
    rx *= guardSpread;
    ly -= guardDrop;
    ry -= guardDrop;
    lz += 0.045;
    rz += 0.045;
  }

  const t = stateDuration > 0 ? Math.min(1, stateTime / stateDuration) : 0;
  const strikeCurve = Math.sin(Math.min(1, t * 1.25) * Math.PI);

  // Reset leg visibility and neutral stance placement before state/pitch logic
  fp.leftLeg.root.visible = false;
  fp.rightLeg.root.visible = false;
  fp.leftLeg.hipPivot.rotation.set(0, 0, 0);
  fp.leftLeg.kneePivot.rotation.set(0, 0, 0);
  fp.leftLeg.anklePivot.rotation.set(0, 0, 0);
  fp.rightLeg.hipPivot.rotation.set(0, 0, 0);
  fp.rightLeg.kneePivot.rotation.set(0, 0, 0);
  fp.rightLeg.anklePivot.rotation.set(0, 0, 0);

  if (state === 'attack_left') {
    if (style === 1) {
      // Muay Thai Sok Ngat/Sok Tat inward-slashing elbow centered directly across screen reticle
      lx = THREE.MathUtils.lerp(lx, -0.09, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.11 + aimShiftY, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, isCompact ? -0.15 : -0.2, strikeCurve);
      lShX = THREE.MathUtils.lerp(lShX, aimHead ? 0.18 : 0.04, strikeCurve);
      lShY = THREE.MathUtils.lerp(lShY, 0.06, strikeCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, -1.18, strikeCurve);
      lElX = THREE.MathUtils.lerp(lElX, 1.5, strikeCurve);
      lWrZ = THREE.MathUtils.lerp(lWrZ, 1.38, strikeCurve);
      lCurl = 0.96;
    } else if (style === 2) {
      // Shaolin blazing open spear-palm thrust converging onto dead-center crosshair
      lx = THREE.MathUtils.lerp(lx, -0.08, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.1 + aimShiftY, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, isCompact ? -0.2 : -0.28, strikeCurve);
      lShX = THREE.MathUtils.lerp(lShX, aimHead ? 0.1 : -0.02, strikeCurve);
      lShY = THREE.MathUtils.lerp(lShY, -0.15, strikeCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.04, strikeCurve);
      lElX = THREE.MathUtils.lerp(lElX, 0.05, strikeCurve);
      lWrZ = THREE.MathUtils.lerp(lWrZ, 0.72, strikeCurve);
      lCurl = THREE.MathUtils.lerp(lCurl, 0.04, strikeCurve);
    } else if (style === 3) {
      // Capoeira sweeping Ginga hook driving right into target center
      lx = THREE.MathUtils.lerp(lx, -0.1, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.11 + aimShiftY, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, isCompact ? -0.17 : -0.23, strikeCurve);
      lShX = THREE.MathUtils.lerp(lShX, aimHead ? 0.12 : -0.02, strikeCurve);
      lShY = THREE.MathUtils.lerp(lShY, 0.08, strikeCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, -1.04, strikeCurve);
      lElX = THREE.MathUtils.lerp(lElX, 0.9, strikeCurve);
      lWrZ = THREE.MathUtils.lerp(lWrZ, 0.2, strikeCurve);
      lCurl = 0.86;
    } else {
      // Karate Kizami-Zuki corkscrew snap punch converging cleanly into center reticle
      lx = THREE.MathUtils.lerp(lx, -0.08, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.09 + aimShiftY, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, isCompact ? -0.22 : -0.3, strikeCurve);
      lShX = THREE.MathUtils.lerp(lShX, aimHead ? 0.11 : -0.02, strikeCurve);
      lShY = THREE.MathUtils.lerp(lShY, -0.15, strikeCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, -0.04, strikeCurve);
      lElX = THREE.MathUtils.lerp(lElX, 0.04, strikeCurve);
      lWrZ = THREE.MathUtils.lerp(lWrZ, 0.0, strikeCurve);
      lCurl = 1.0;
      rz += 0.06 * strikeCurve;
    }
  } else if (state === 'attack_right') {
    if (style === 1) {
      // Muay Thai Sok Tat horizontal cross-elbow centered straight across reticle
      rx = THREE.MathUtils.lerp(rx, 0.09, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.11 + aimShiftY, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, isCompact ? -0.15 : -0.2, strikeCurve);
      rShX = THREE.MathUtils.lerp(rShX, aimHead ? 0.18 : 0.04, strikeCurve);
      rShY = THREE.MathUtils.lerp(rShY, -0.06, strikeCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, 1.18, strikeCurve);
      rElX = THREE.MathUtils.lerp(rElX, 1.5, strikeCurve);
      rWrZ = THREE.MathUtils.lerp(rWrZ, -1.38, strikeCurve);
      rCurl = 0.96;
    } else if (style === 2) {
      // Shaolin chain-palm chop converging onto dead-center reticle
      rx = THREE.MathUtils.lerp(rx, 0.08, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.1 + aimShiftY, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, isCompact ? -0.2 : -0.28, strikeCurve);
      rShX = THREE.MathUtils.lerp(rShX, aimHead ? 0.1 : -0.02, strikeCurve);
      rShY = THREE.MathUtils.lerp(rShY, 0.15, strikeCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, 0.04, strikeCurve);
      rElX = THREE.MathUtils.lerp(rElX, 0.05, strikeCurve);
      rWrZ = THREE.MathUtils.lerp(rWrZ, -0.58, strikeCurve);
      rCurl = THREE.MathUtils.lerp(rCurl, 0.08, strikeCurve);
      lz += 0.1 * strikeCurve;
      lWrZ = THREE.MathUtils.lerp(lWrZ, 1.85, strikeCurve);
    } else if (style === 4) {
      // Karate explosive Gyaku-Zuki corkscrew straight to center + crisp left Hikite recoil
      rx = THREE.MathUtils.lerp(rx, 0.08, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.09 + aimShiftY, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, isCompact ? -0.22 : -0.3, strikeCurve);
      rShX = THREE.MathUtils.lerp(rShX, aimHead ? 0.11 : -0.02, strikeCurve);
      rShY = THREE.MathUtils.lerp(rShY, 0.15, strikeCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, 0.04, strikeCurve);
      rElX = THREE.MathUtils.lerp(rElX, 0.04, strikeCurve);
      rWrZ = THREE.MathUtils.lerp(rWrZ, 0.0, strikeCurve);
      rCurl = 1.0;

      lx = THREE.MathUtils.lerp(lx, -0.27, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.39, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, 0.28, strikeCurve);
      lShX = THREE.MathUtils.lerp(lShX, -0.3, strikeCurve);
      lElX = THREE.MathUtils.lerp(lElX, 0.84, strikeCurve);
      lWrZ = THREE.MathUtils.lerp(lWrZ, Math.PI, strikeCurve);
    } else {
      // Capoeira rising corkscrew Galopante open-palm slap landing on target center
      rx = THREE.MathUtils.lerp(rx, 0.1, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.1 + aimShiftY, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, isCompact ? -0.17 : -0.23, strikeCurve);
      rShX = THREE.MathUtils.lerp(rShX, aimHead ? 0.14 : 0.02, strikeCurve);
      rShY = THREE.MathUtils.lerp(rShY, -0.08, strikeCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, 1.02, strikeCurve);
      rElX = THREE.MathUtils.lerp(rElX, 0.62, strikeCurve);
      rWrZ = THREE.MathUtils.lerp(rWrZ, -0.35, strikeCurve);
      rCurl = 0.18;
      lz += 0.08 * strikeCurve;
    }
  } else if (state === 'attack_kick') {
    const kickCurve = Math.sin(t * Math.PI);
    const kickPitch = aimHead ? 1.56 : 1.38;
    const kickHeight = (aimHead ? -0.06 : -0.16) - (isCompact ? 0.06 : 0);
    fp.rightLeg.root.visible = true;
    if (style === 1) {
      // Muay Thai horizontal shin roundhouse whip extending forward onto target
      fp.rightLeg.root.position.set(
        THREE.MathUtils.lerp(0.36, -0.18, t),
        THREE.MathUtils.lerp(-0.32, kickHeight, kickCurve),
        THREE.MathUtils.lerp(0.12, -0.32, kickCurve),
      );
      fp.rightLeg.hipPivot.rotation.set(
        THREE.MathUtils.lerp(0.65, kickPitch, kickCurve),
        THREE.MathUtils.lerp(-0.42, 0.45, t),
        0.92 * kickCurve,
      );
      fp.rightLeg.kneePivot.rotation.set(THREE.MathUtils.lerp(-0.68, -0.06, kickCurve), 0, 0);
      fp.rightLeg.anklePivot.rotation.set(0.38 * kickCurve, 0, 0);
      rx += 0.08 * kickCurve;
      ry -= 0.08 * kickCurve;
      rShZ += 0.32 * kickCurve;
    } else if (style === 2) {
      // Shaolin upright high Outside Crescent Kick sweep
      fp.rightLeg.root.position.set(
        THREE.MathUtils.lerp(-0.28, 0.34, t),
        THREE.MathUtils.lerp(-0.3, kickHeight + 0.02, kickCurve),
        THREE.MathUtils.lerp(0.14, -0.3, kickCurve),
      );
      fp.rightLeg.hipPivot.rotation.set(
        THREE.MathUtils.lerp(0.6, kickPitch + 0.04, kickCurve),
        THREE.MathUtils.lerp(0.42, -0.58, t),
        -0.32 * kickCurve,
      );
      fp.rightLeg.kneePivot.rotation.set(-0.08, 0, 0);
      fp.rightLeg.anklePivot.rotation.set(0.15, 0, 0);
    } else if (style === 3) {
      // Capoeira Meia Lua sweep arc
      fp.rightLeg.root.position.set(
        THREE.MathUtils.lerp(-0.4, 0.38, t),
        THREE.MathUtils.lerp(-0.34, kickHeight, kickCurve),
        THREE.MathUtils.lerp(0.12, -0.34, kickCurve),
      );
      fp.rightLeg.hipPivot.rotation.set(
        THREE.MathUtils.lerp(0.55, kickPitch, kickCurve),
        THREE.MathUtils.lerp(0.62, -0.68, t),
        -0.62 * kickCurve,
      );
      fp.rightLeg.kneePivot.rotation.set(-0.06, 0, 0);
      ly -= 0.1 * kickCurve;
      ry -= 0.1 * kickCurve;
    } else {
      // Karate 3-beat chambered Mawashi-Geri: fast knee chamber -> sharp whip snap onto target -> recoil
      const snap = t < 0.28 ? 0 : t < 0.68 ? Math.sin(((t - 0.28) / 0.4) * Math.PI) : 0;
      const chamber = t < 0.28 ? t / 0.28 : t < 0.68 ? 1 : (1 - t) / 0.32;
      fp.rightLeg.root.position.set(
        THREE.MathUtils.lerp(0.28, -0.04, snap),
        THREE.MathUtils.lerp(-0.36, kickHeight, chamber),
        THREE.MathUtils.lerp(0.14, -0.32, snap),
      );
      fp.rightLeg.hipPivot.rotation.set(
        THREE.MathUtils.lerp(0.55, kickPitch, chamber),
        THREE.MathUtils.lerp(-0.28, 0.32, snap),
        0.52 * chamber,
      );
      fp.rightLeg.kneePivot.rotation.set(THREE.MathUtils.lerp(-1.42, -0.04, snap), 0, 0);
      fp.rightLeg.anklePivot.rotation.set(0.42 * snap, 0, 0);
    }
    ly -= 0.06 * kickCurve;
    ry -= 0.06 * kickCurve;
  } else if (state === 'block') {
    // High tight peekaboo/shell cover blocking head & jaw while keeping center clear on mobile
    const guardSway = moveSpeed > 0.25 ? Math.sin(time * 8.4) * 0.01 : 0;
    const guardBob = moveSpeed > 0.25 ? Math.abs(Math.cos(time * 8.4)) * 0.01 : 0;
    lx = (isCompact ? -0.2 : -0.17) + guardSway * 0.4;
    ly = (isCompact ? -0.28 : -0.23) + guardBob;
    lz = isCompact ? 0.12 : 0.08;
    lShX = -0.12;
    lShY = -0.32;
    lShZ = -0.26;
    lElX = 1.24;
    lWrZ = 1.05;
    lCurl = 0.94;

    rx = (isCompact ? 0.2 : 0.17) + guardSway * 0.4;
    ry = (isCompact ? -0.28 : -0.23) + guardBob;
    rz = isCompact ? 0.12 : 0.08;
    rShX = -0.12;
    rShY = 0.32;
    rShZ = 0.26;
    rElX = 1.24;
    rWrZ = -1.05;
    rCurl = 0.94;
  } else if (state === 'capturing') {
    const tense = Math.sin(time * 24) * 0.01;
    const isLegGrab = p.capturedPart === 'leg';
    lx = -0.17 + tense;
    ly = (isLegGrab ? -0.3 : -0.22) - (isCompact ? 0.05 : 0);
    lz = 0.04;
    lShX = isLegGrab ? -0.26 : -0.04;
    lShY = -0.28;
    lElX = 0.42;
    lWrZ = 1.28;
    lCurl = 0.96;

    rx = 0.17 - tense;
    ry = (isLegGrab ? -0.3 : -0.22) - (isCompact ? 0.05 : 0);
    rz = 0.04;
    rShX = isLegGrab ? -0.26 : -0.04;
    rShY = 0.28;
    rElX = 0.42;
    rWrZ = -1.28;
    rCurl = 0.96;
  } else if (state === 'breaking') {
    const snap = Math.sin(t * Math.PI);
    lx = -0.18 - snap * 0.14;
    ly = -0.24 + snap * 0.1;
    lz = 0.06;
    lShX = -0.08;
    lShY = -0.15 + snap * 0.35;
    lShZ = -0.65 * snap;
    lElX = 0.65;
    lWrZ = 1.25;
    lCurl = 1.0;

    rx = 0.18 + snap * 0.14;
    ry = -0.24 - snap * 0.1;
    rz = 0.06;
    rShX = -0.08;
    rShY = 0.15 - snap * 0.35;
    rShZ = 0.65 * snap;
    rElX = 0.65;
    rWrZ = -1.25;
    rCurl = 1.0;
  } else if (state === 'captured') {
    const shake = Math.sin(time * 28) * 0.026;
    lx = -0.2 + shake;
    ly = isCompact ? -0.31 : -0.26;
    lz = 0.1;
    lElX = 0.88;
    rx = 0.2 - shake;
    ry = isCompact ? -0.31 : -0.26;
    rz = 0.1;
    rElX = 0.88;
    lCurl = 0.9;
    rCurl = 0.9;
  } else if (state === 'jump_attack') {
    lx = -0.22;
    ly = isCompact ? -0.28 : -0.22;
    lz = 0.1;
    lElX = 1.05;
    rx = 0.22;
    ry = isCompact ? -0.28 : -0.22;
    rz = 0.1;
    rElX = 1.05;
    lCurl = 0.9;
    rCurl = 0.9;

    // Flying Thai knee or flying dive stomp clearly visible below view
    fp.rightLeg.root.visible = true;
    if (style === 1) {
      fp.rightLeg.root.position.set(0.08, -0.26, -0.06);
      fp.rightLeg.hipPivot.rotation.set(1.38, 0, 0.08);
      fp.rightLeg.kneePivot.rotation.set(-1.35, 0, 0);
    } else {
      fp.rightLeg.root.position.set(0.1, -0.32, -0.08);
      fp.rightLeg.hipPivot.rotation.set(1.22, 0, 0);
      fp.rightLeg.kneePivot.rotation.set(-0.22, 0, 0);
      fp.rightLeg.anklePivot.rotation.set(0.25, 0, 0);
    }
  } else if (state === 'downed') {
    // On the canvas mat looking upward: arms brace defensively and legs + bare feet extend visibly forward
    lx = -0.26;
    ly = -0.34;
    lz = 0.12;
    lElX = 0.85;
    rx = 0.26;
    ry = -0.34;
    rz = 0.12;
    rElX = 0.85;
    lCurl = 0.55;
    rCurl = 0.55;

    fp.leftLeg.root.visible = true;
    fp.rightLeg.root.visible = true;
    fp.leftLeg.root.position.set(-0.15, -0.26, -0.22);
    fp.leftLeg.hipPivot.rotation.set(1.42, 0.08, 0.06);
    fp.leftLeg.kneePivot.rotation.set(-0.22, 0, 0);
    fp.leftLeg.anklePivot.rotation.set(0.15, 0, 0);

    fp.rightLeg.root.position.set(0.15, -0.26, -0.2);
    fp.rightLeg.hipPivot.rotation.set(1.38, -0.08, -0.06);
    fp.rightLeg.kneePivot.rotation.set(-0.26, 0, 0);
    fp.rightLeg.anklePivot.rotation.set(0.2, 0, 0);
  } else if (fpsPitch < -0.25) {
    // Pitch-aware downward stance leg reveal: glancing down shows your own martial arts legs & bare feet!
    const lookDownFrac = THREE.MathUtils.clamp((-fpsPitch - 0.25) / 0.45, 0, 1);
    const stepCycle = isMoving ? Math.sin(time * (isRunning ? 12.6 : 8.2)) * (isRunning ? 0.38 : 0.22) : 0;
    const baseY = THREE.MathUtils.lerp(-0.98, -0.62, lookDownFrac);

    fp.leftLeg.root.visible = true;
    fp.rightLeg.root.visible = true;

    fp.leftLeg.root.position.set(-0.16, baseY, -0.14 - stepCycle * 0.14);
    fp.leftLeg.hipPivot.rotation.set(0.25 + stepCycle, 0.08, 0.06);
    fp.leftLeg.kneePivot.rotation.set(-0.18 - Math.max(0, -stepCycle) * 0.5, 0, 0);

    fp.rightLeg.root.position.set(0.16, baseY, -0.02 + stepCycle * 0.14);
    fp.rightLeg.hipPivot.rotation.set(-0.08 - stepCycle, -0.08, -0.06);
    fp.rightLeg.kneePivot.rotation.set(-0.16 - Math.max(0, stepCycle) * 0.5, 0, 0);
  }

  fp.leftArm.root.position.set(lx + bobX, ly - bobY, lz);
  fp.leftArm.shoulderPivot.rotation.set(lShX, lShY, lShZ, 'YXZ');
  fp.leftArm.elbowPivot.rotation.set(lElX, 0, 0);
  fp.leftArm.wristPivot.rotation.set(lWrX, lWrY, lWrZ);
  setHandCurl(fp.leftArm, 1, lCurl);

  fp.rightArm.root.position.set(rx + bobX, ry - bobY, rz);
  fp.rightArm.shoulderPivot.rotation.set(rShX, rShY, rShZ, 'YXZ');
  fp.rightArm.elbowPivot.rotation.set(rElX, 0, 0);
  fp.rightArm.wristPivot.rotation.set(rWrX, rWrY, rWrZ);
  setHandCurl(fp.rightArm, -1, rCurl);
}

// Pre-allocated scratch helpers for zero-GC per-frame skeletal retargeting
const _glbEuler = new THREE.Euler();
const _glbDeltaQuat = new THREE.Quaternion();
const _glbTorsoQuat = new THREE.Quaternion();
const _glbUpperQuat = new THREE.Quaternion();
const _glbJointQuat = new THREE.Quaternion();
const _glbPoseQuat = new THREE.Quaternion();
const _glbTargetCharQuat = new THREE.Quaternion();
const _glbParentCharQuat = new THREE.Quaternion();
const _glbParentInvQuat = new THREE.Quaternion();
const _glbUpperEuler = new THREE.Euler();
const _glbElbowEuler = new THREE.Euler();
const _fingerAxis = new THREE.Vector3();
const _fingerQuat = new THREE.Quaternion();

function applyGlbFingerCurls(
  glb: LoadedGlbInstance,
  leftCurl: number,
  rightCurl: number,
): void {
  const leftList = glb.fingerCurls.left;
  for (let i = 0; i < leftList.length; i++) {
    const info = leftList[i];
    _fingerAxis.copy(info.curlAxisLocal);
    _fingerQuat.setFromAxisAngle(_fingerAxis, info.maxCurl * leftCurl);
    info.bone.quaternion.copy(info.restLocalQuat).multiply(_fingerQuat);
  }
  const rightList = glb.fingerCurls.right;
  for (let i = 0; i < rightList.length; i++) {
    const info = rightList[i];
    _fingerAxis.copy(info.curlAxisLocal);
    _fingerQuat.setFromAxisAngle(_fingerAxis, info.maxCurl * rightCurl);
    info.bone.quaternion.copy(info.restLocalQuat).multiply(_fingerQuat);
  }
}

function computeParentCharQuat(parentChain: THREE.Object3D[], out: THREE.Quaternion): void {
  out.identity();
  for (let i = parentChain.length - 1; i >= 0; i--) {
    out.multiply(parentChain[i].quaternion);
  }
}

function rotateGlbBoneCharSpace(
  glb: LoadedGlbInstance,
  bone: THREE.Bone | undefined,
  rx: number,
  ry: number,
  rz: number,
): void {
  if (!bone) return;
  const info = glb.boneRest.get(bone);
  if (!info) return;

  _glbEuler.set(rx, ry, rz, 'YXZ');
  _glbDeltaQuat.setFromEuler(_glbEuler);
  _glbTargetCharQuat.copy(_glbDeltaQuat).multiply(info.restCharQuat);

  computeParentCharQuat(info.parentChain, _glbParentCharQuat);
  _glbParentInvQuat.copy(_glbParentCharQuat).invert();
  bone.quaternion.copy(_glbParentInvQuat).multiply(_glbTargetCharQuat);
}

/**
 * Maps a bone from its character-space rest direction -> neutral downward (0, -1, 0) frame
 * via precomputed restToDownQuat, then applies the exact martial-arts pose rotation cleanly
 * with zero shortest-arc axial twist or 180-degree flips.
 */
function poseGlbLimbFromDown(
  glb: LoadedGlbInstance,
  bone: THREE.Bone | undefined,
  poseCharQuat: THREE.Quaternion,
): void {
  if (!bone) return;
  const info = glb.boneRest.get(bone);
  if (!info) return;

  _glbTargetCharQuat
    .copy(poseCharQuat)
    .multiply(info.restToDownQuat)
    .multiply(info.restCharQuat);

  computeParentCharQuat(info.parentChain, _glbParentCharQuat);
  _glbParentInvQuat.copy(_glbParentCharQuat).invert();
  bone.quaternion.copy(_glbParentInvQuat).multiply(_glbTargetCharQuat);
}

function resetGlbBoneToRest(glb: LoadedGlbInstance, bone: THREE.Bone | undefined): void {
  if (!bone) return;
  const info = glb.boneRest.get(bone);
  if (!info) return;
  bone.quaternion.copy(info.restLocalQuat);
}

/**
 * Full-Body Realistic Real-Life Martial Arts Kinematics for all 4 styles!
 * Anatomical Coordinate Convention (matches both procedural rig & normalized glTF/Meshy rigs):
 *   +Z = Forward, +Y = Up, +X = Left Side, -X = Right Side
 *   Left limb (+X):  +Z rotation = outward abduction, -Z rotation = inward adduction
 *   Right limb (-X): -Z rotation = outward abduction, +Z rotation = inward adduction
 *   Torso Y twist:   negative = turns Left (+X) shoulder forward, positive = turns Right (-X) shoulder forward
 */
export function animateFighterRig(rig: FighterRig, p: FighterAnimParams): void {
  const {
    state,
    style,
    stateTime,
    stateDuration,
    time,
    moveSpeed,
    aimHead,
    hitFlash,
    capturedPart,
    jumpY,
  } = p;

  if (hitFlash > 0) {
    rig.skinMaterial.emissive.setHex(0xff3b2f);
    rig.skinMaterial.emissiveIntensity = hitFlash * 0.72;
    rig.pantsMaterial.emissive.setHex(0xff3b2f);
    rig.pantsMaterial.emissiveIntensity = hitFlash * 0.32;
  } else {
    rig.skinMaterial.emissiveIntensity = 0;
    rig.pantsMaterial.emissiveIntensity = 0;
  }

  const shadowScale = Math.max(0.45, 1 - jumpY * 0.22);
  rig.contactShadow.scale.set(shadowScale, shadowScale, 1);

  const shieldMat = rig.shieldAura.material as THREE.MeshBasicMaterial;
  shieldMat.opacity = state === 'block' ? 0.22 : 0;

  rig.bodyPivot.position.set(0, jumpY, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.torsoGroup.rotation.set(0, 0, 0, 'YXZ');
  rig.headGroup.rotation.set(aimHead ? -0.1 : 0.05, 0, 0);

  let lShX = -0.95;
  let lShY = 0;
  let lShZ = -0.18;
  let lElX = -1.45;
  let lForeY = 0;
  let rShX = -1.05;
  let rShY = 0;
  let rShZ = 0.18;
  let rElX = -1.55;
  let rForeY = 0;
  let torsoY = -0.16;
  let torsoX = 0.05;
  let torsoZ = 0;
  let lHipX = -0.18;
  let lHipZ = 0.08;
  let lKneeX = 0.25;
  let rHipX = 0.16;
  let rHipZ = -0.08;
  let rKneeX = 0.22;

  const breath = Math.sin(time * 4.2) * 0.04;

  // Authentic real-life martial arts stances squared cleanly forward toward center target
  if (style === 1) {
    // 1. MUAY THAI: Tall upright Nak Muay stance, high hands framing temples, rhythmic lead shin-check bounce
    const thaiBeat = Math.max(0, Math.sin(time * 5.6));
    lShX = -1.42 + breath;
    rShX = -1.46 - breath;
    lElX = -1.78;
    rElX = -1.82;
    lShZ = -0.14;
    rShZ = 0.14;
    lForeY = 0.18;
    rForeY = -0.18;
    torsoY = -0.1;
    torsoX = 0.04;
    lHipX = -0.24 - thaiBeat * 0.26;
    lKneeX = 0.3 + thaiBeat * 0.34;
    lHipZ = 0.1;
    rHipX = 0.16;
    rHipZ = -0.1;
    rKneeX = 0.2;
    rig.bodyPivot.position.y += thaiBeat * 0.045;
  } else if (style === 2) {
    // 2. KUNG FU SHAOLIN: Deep rooted stance, lead spear-palm aimed straight ahead, rear chambered palm
    lShX = -1.24 + breath * 0.5;
    lElX = -0.35;
    lShZ = 0.24; // counter-balances torsoY (-0.24) so lead palm aims straight toward opponent!
    lForeY = 0.34;
    rShX = 0.25;
    rElX = -1.92;
    rShZ = -0.18;
    rForeY = 0.78;
    torsoY = -0.24;
    torsoX = 0.1;
    rig.bodyPivot.position.y -= 0.065;
    lHipX = -0.52;
    lHipZ = 0.2;
    lKneeX = 0.72;
    rHipX = 0.34;
    rHipZ = -0.2;
    rKneeX = 0.44;
  } else if (style === 3) {
    // 3. CAPOEIRA: Centered forward Ginga footwork & protective weave keeping shoulders aimed ahead
    const ginga = Math.sin(time * 4.5);
    const gingaAbs = Math.abs(ginga);
    torsoY = ginga * 0.24;
    torsoZ = -ginga * 0.1;
    torsoX = 0.14 + gingaAbs * 0.06;
    rig.bodyPivot.position.x = ginga * 0.04;
    rig.bodyPivot.position.y -= 0.045 + gingaAbs * 0.04;
    lShX = -1.05 + ginga * 0.38;
    lShZ = -0.16 + ginga * 0.12;
    lElX = -1.35;
    lForeY = 0.25 + ginga * 0.14;
    rShX = -1.05 - ginga * 0.38;
    rShZ = 0.16 + ginga * 0.12;
    rElX = -1.35;
    rForeY = -0.25 + ginga * 0.14;
    lHipX = -0.34 + ginga * 0.42;
    rHipX = -0.34 - ginga * 0.42;
    lHipZ = 0.16;
    rHipZ = -0.16;
    lKneeX = 0.52;
    rKneeX = 0.52;
  } else {
    // 4. KARATE: Bladed Zenkutsu-dachi front stance + lead guard aimed forward + crisp Hikite rear chamber
    lShX = -1.16 + breath * 0.4;
    lElX = -0.82;
    lShZ = 0.22; // counter-balances torsoY (-0.24) so lead guard points dead-on opponent!
    lForeY = 0.24;
    rShX = 0.28;
    rElX = -1.92;
    rShZ = -0.16;
    rForeY = 0.85;
    torsoY = -0.24;
    torsoX = 0.06;
    rig.bodyPivot.position.y -= 0.05;
    lHipX = -0.46;
    lHipZ = 0.12;
    lKneeX = 0.58;
    rHipX = 0.38;
    rHipZ = -0.12;
    rKneeX = 0.22;
  }

  if (state === 'move' || state === 'run') {
    const isRun = state === 'run';
    const freq = isRun ? 13.5 : 8.5;
    const stride = isRun ? 0.72 : 0.44;
    const cycle = Math.sin(time * freq);
    lHipX = cycle * stride;
    rHipX = -cycle * stride;
    lKneeX = Math.max(0.12, -cycle * stride * 0.9 + 0.26);
    rKneeX = Math.max(0.12, cycle * stride * 0.9 + 0.26);
    torsoX = isRun ? 0.28 : 0.12;
    torsoY *= isRun ? 0.3 : 0.65;
    rig.bodyPivot.position.y += Math.abs(Math.cos(time * freq)) * (isRun ? 0.08 : 0.04);
    if (isRun) {
      rig.bodyPivot.position.x = 0;
      lShX = -0.6 - cycle * 0.55;
      rShX = -0.6 + cycle * 0.55;
      lShZ = -0.06;
      rShZ = 0.06;
      lElX = -1.35;
      rElX = -1.35;
      lForeY = 0;
      rForeY = 0;
    } else {
      lShX += cycle * 0.14;
      rShX -= cycle * 0.14;
    }
  }

  if (state !== 'idle' && state !== 'move') {
    rig.bodyPivot.position.x = 0;
  }

  const t = stateDuration > 0 ? Math.min(1, stateTime / stateDuration) : 0;
  const punchCurve = Math.sin(Math.min(1, t * 1.25) * Math.PI);

  if (state === 'attack_left') {
    const headLift = aimHead ? -0.2 : 0.16;
    if (style === 1) {
      // Muay Thai Sok Ngat/Sok Tat: torso drives forward, elbow slashes across +Z centerline
      torsoY = THREE.MathUtils.lerp(torsoY, -0.34, punchCurve);
      torsoX = 0.24 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.6 + headLift, punchCurve);
      lShY = THREE.MathUtils.lerp(0, -0.82, punchCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.08, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -1.4, punchCurve);
      lForeY = THREE.MathUtils.lerp(lForeY, 0.35, punchCurve);
      rShX = -1.44;
      rElX = -1.82;
      rShZ = 0.18;
      rForeY = -0.18;
    } else if (style === 2) {
      // Shaolin: blazing straight spear-palm thrust converging onto dead-center +Z
      torsoY = THREE.MathUtils.lerp(torsoY, -0.38, punchCurve);
      torsoX = 0.18 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.6 + headLift, punchCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.14, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.02, punchCurve);
      lForeY = THREE.MathUtils.lerp(lForeY, 0.72, punchCurve);
      rShX = 0.26;
      rElX = -1.92;
      rForeY = 0.78;
    } else if (style === 4) {
      // Karate Kizami-Zuki straight lunge punch straight into center + Hikite rear retraction
      torsoY = THREE.MathUtils.lerp(torsoY, -0.4, punchCurve);
      torsoX = 0.2 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.62 + headLift, punchCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.16, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.02, punchCurve);
      lForeY = THREE.MathUtils.lerp(lForeY, 0.85, punchCurve);
      rShX = 0.38;
      rElX = -1.94;
      rShZ = -0.16;
      rForeY = 0.88;
    } else {
      // Capoeira: tight Ginga hook driving straight into front centerline
      torsoY = THREE.MathUtils.lerp(torsoY, -0.34, punchCurve);
      torsoX = 0.22 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.58 + headLift, punchCurve);
      lShY = THREE.MathUtils.lerp(0, -0.6, punchCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.12, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.88, punchCurve);
      lForeY = THREE.MathUtils.lerp(lForeY, 0.45, punchCurve);
      rShX = -1.1;
      rElX = -1.55;
    }
  } else if (state === 'attack_right') {
    const headLift = aimHead ? -0.2 : 0.16;
    if (style === 1) {
      // Muay Thai Sok Tat: cross-elbow slashing cleanly across +Z centerline
      torsoY = THREE.MathUtils.lerp(torsoY, 0.34, punchCurve);
      torsoX = 0.26 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.6 + headLift, punchCurve);
      rShY = THREE.MathUtils.lerp(0, 0.82, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.08, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -1.4, punchCurve);
      rForeY = THREE.MathUtils.lerp(rForeY, -0.35, punchCurve);
      lShX = -1.44;
      lElX = -1.82;
      lShZ = -0.18;
      lForeY = 0.18;
    } else if (style === 2) {
      // Shaolin: rapid straight chain-palm strike converging onto +Z center
      torsoY = THREE.MathUtils.lerp(torsoY, 0.38, punchCurve);
      torsoX = 0.2 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.62 + headLift, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.14, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.02, punchCurve);
      rForeY = THREE.MathUtils.lerp(rForeY, -0.72, punchCurve);
      lShX = -1.1;
      lElX = -1.65;
    } else if (style === 4) {
      // Karate Gyaku-Zuki corkscrew reverse punch driving dead-center + crisp left Hikite pull
      torsoY = THREE.MathUtils.lerp(torsoY, 0.42, punchCurve);
      torsoX = 0.24 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.64 + headLift, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.16, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.02, punchCurve);
      rForeY = THREE.MathUtils.lerp(rForeY, -0.85, punchCurve);
      lShX = THREE.MathUtils.lerp(lShX, 0.36, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -1.94, punchCurve);
      lShZ = 0.16;
      lForeY = THREE.MathUtils.lerp(lForeY, -0.82, punchCurve);
    } else {
      // Capoeira: rising corkscrew Galopante strike sweeping straight onto centerline
      torsoY = THREE.MathUtils.lerp(torsoY, 0.34, punchCurve);
      torsoX = 0.18 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.6 + headLift, punchCurve);
      rShY = THREE.MathUtils.lerp(0, 0.56, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.12, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.56, punchCurve);
      rForeY = THREE.MathUtils.lerp(rForeY, -0.45, punchCurve);
      lShX = -1.1;
      lElX = -1.55;
    }
  } else if (state === 'attack_kick') {
    const kickCurve = Math.sin(t * Math.PI);
    const highAngle = aimHead ? -1.88 : -1.32;

    if (style === 1) {
      // Muay Thai Tei Tad: Tight shin roundhouse whipping cleanly through +Z centerline
      const sweepArc = THREE.MathUtils.lerp(-0.14, 0.16, Math.min(1, t * 1.35));
      torsoX = -0.2 * kickCurve;
      torsoZ = -0.34 * kickCurve;
      torsoY = 0.42 * kickCurve;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle, kickCurve);
      rHipZ = sweepArc * kickCurve;
      rKneeX = THREE.MathUtils.lerp(0.7, 0.06, kickCurve);
      rShX = THREE.MathUtils.lerp(-1.2, 0.72, kickCurve);
      rShZ = -0.32 * kickCurve;
      rElX = -0.25;
      rForeY = 0;
      lShX = -1.46;
      lElX = -1.8;
      lShZ = -0.16;
      lForeY = 0.2;
    } else if (style === 2) {
      // Shaolin Bai Lian Tui: high sweeping Outside Crescent Kick cutting right through centerline
      const crescentArc = THREE.MathUtils.lerp(0.18, -0.16, Math.min(1, t * 1.3));
      torsoX = -0.12 * kickCurve;
      torsoY = 0.24 * kickCurve;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle - 0.12, kickCurve);
      rHipZ = crescentArc * kickCurve;
      rKneeX = 0.06;
      lShX = -1.12;
      lShZ = 0.55 * kickCurve;
      lElX = -0.35;
      lForeY = 0.4;
      rShX = -1.12;
      rShZ = -0.55 * kickCurve;
      rElX = -0.35;
      rForeY = -0.4;
    } else if (style === 3) {
      // Capoeira Meia Lua de Compasso: 360° pivot while rear-extended heel whips straight through world +Z at t=0.5!
      rig.bodyPivot.position.y -= 0.14 * kickCurve;
      torsoX = 0.66 * kickCurve;
      torsoY = 0;
      rig.bodyPivot.rotation.y = t * Math.PI * 2;
      rHipX = (aimHead ? 1.56 : 1.38) * kickCurve;
      rHipZ = -0.22 * kickCurve;
      rKneeX = 0.05;
      lShX = -1.72;
      rShX = -1.55;
      lShZ = -0.15;
      rShZ = 0.15;
      lElX = -0.18;
      rElX = -0.18;
      lForeY = 0.62 * kickCurve;
      rForeY = -0.62 * kickCurve;
    } else {
      // Karate 3-Beat Chambered Mawashi-Geri: fast knee chamber -> sharp whip snap straight through +Z -> recoil
      const chamber = t < 0.26 ? t / 0.26 : t < 0.68 ? 1 : (1 - t) / 0.32;
      const snap = t < 0.26 ? 0 : t < 0.68 ? Math.sin(((t - 0.26) / 0.42) * Math.PI) : 0;
      torsoZ = -0.3 * chamber;
      torsoY = 0.42 * chamber;
      torsoX = -0.16 * chamber;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle, chamber);
      rHipZ = THREE.MathUtils.lerp(-0.14, 0.16, snap) * chamber;
      rKneeX = THREE.MathUtils.lerp(1.85, 0.04, snap);
      lShX = -1.28;
      rShX = -1.18;
      lShZ = -0.16;
      rShZ = 0.16;
      lForeY = 0.24;
      rForeY = -0.24;
    }
    lHipX = 0.1;
    lHipZ = 0.06;
    lKneeX = 0.14;
  } else if (state === 'block') {
    const moveBlend = moveSpeed > 0.2 ? Math.min(1, moveSpeed / 3.8) : 0;
    const cycle = Math.sin(time * 8.4) * moveBlend;
    torsoX = 0.16;
    torsoY = 0;
    lShX = -1.55;
    lShZ = -0.34; // inward shield across face/chest
    lElX = -1.85;
    lForeY = 0.22;
    rShX = -1.55;
    rShZ = 0.34;
    rElX = -1.85;
    rForeY = -0.22;
    lHipX = THREE.MathUtils.lerp(-0.32, cycle * 0.36, moveBlend);
    rHipX = THREE.MathUtils.lerp(-0.16, -cycle * 0.36, moveBlend);
    lKneeX = THREE.MathUtils.lerp(0.46, Math.max(0.18, -cycle * 0.34 + 0.34), moveBlend);
    rKneeX = THREE.MathUtils.lerp(0.36, Math.max(0.18, cycle * 0.34 + 0.34), moveBlend);
    rig.bodyPivot.position.y += -0.04 + Math.abs(Math.cos(time * 8.4)) * 0.028 * moveBlend;
  } else if (state === 'jump_attack') {
    if (style === 1) {
      // Muay Thai Khao Loi: Flying Thai Knee + double clinch pull
      torsoX = 0.35;
      torsoY = 0;
      lShX = -1.55;
      rShX = -1.55;
      lShZ = -0.22;
      rShZ = 0.22;
      lElX = -1.65;
      rElX = -1.65;
      lForeY = 0.2;
      rForeY = -0.2;
      rHipX = -1.72;
      rKneeX = 2.05;
      lHipX = -0.35;
      lKneeX = 0.65;
    } else if (style === 2) {
      // Shaolin Dragon Flying Kick
      torsoX = 0.38;
      torsoY = 0;
      lShX = 0.55;
      rShX = 0.55;
      lShZ = 0.55;
      rShZ = -0.55;
      lElX = -0.4;
      rElX = -0.4;
      lForeY = 0.35;
      rForeY = -0.35;
      lHipX = -1.52;
      lKneeX = 0.16;
      rHipX = -0.42;
      rKneeX = 1.45;
    } else if (style === 3) {
      // Capoeira Armada Pulada spinning aerial kick
      rig.bodyPivot.rotation.y = t * Math.PI * 2;
      torsoX = 0.25;
      torsoY = 0;
      rHipX = -1.58;
      rHipZ = -0.28;
      rKneeX = 0.08;
      lHipX = -0.85;
      lKneeX = 1.25;
    } else {
      // Karate Tobi-Geri flying dive kick
      torsoX = 0.42;
      torsoY = 0;
      lShX = -1.5;
      rShX = -1.3;
      lShZ = -0.2;
      rShZ = 0.2;
      lElX = -1.55;
      rElX = -1.55;
      lHipX = -1.25;
      lKneeX = 0.2;
      rHipX = -0.55;
      rKneeX = 1.45;
    }
  } else if (state === 'jump_back') {
    torsoX = -0.35;
    torsoY = 0;
    rig.bodyPivot.rotation.x = -t * Math.PI * 2;
    lHipX = -0.7;
    rHipX = -0.7;
    lKneeX = 1.2;
    rKneeX = 1.2;
  } else if (state === 'capturing') {
    const isLegGrab = capturedPart === 'leg';
    torsoX = isLegGrab ? 0.34 : 0.22;
    torsoY = -0.15;
    lShX = isLegGrab ? -1.12 : -1.38;
    lShZ = -0.24;
    lElX = -0.78;
    lForeY = 0.35;
    rShX = isLegGrab ? -1.12 : -1.38;
    rShZ = 0.24;
    rElX = -0.78;
    rForeY = -0.35;
  } else if (state === 'breaking') {
    const snap = Math.sin(t * Math.PI);
    torsoX = 0.32;
    torsoY = 0.85 * snap;
    lShX = -1.5;
    rShX = -1.2;
    lElX = -0.4;
    rElX = -1.2;
    rHipX = -0.95 * snap;
    rKneeX = 1.15 * snap;
  } else if (state === 'captured') {
    const shake = Math.sin(time * 28) * 0.08;
    torsoX = -0.18;
    torsoY = shake;
    if (capturedPart === 'leg') {
      rHipX = -1.2;
      rKneeX = 0.1;
      lShX = -0.5 + shake;
      rShX = -0.5 - shake;
    } else {
      rShX = -1.65;
      rElX = -0.08;
      lShX = -1.0;
      lElX = -1.2;
    }
  } else if (state === 'stunned') {
    torsoX = -0.32 * Math.sin(t * Math.PI);
    torsoY = 0;
    rig.headGroup.rotation.x = -0.35 * Math.sin(t * Math.PI);
    lShX = -0.5;
    rShX = -0.5;
  } else if (state === 'downed' || state === 'ko') {
    rig.bodyPivot.position.y = 0.16;
    rig.bodyPivot.rotation.x = -Math.PI / 2;
    torsoX = 0;
    torsoY = 0;
    torsoZ = 0;
    lShX = -0.35;
    lShZ = 0.55; // sprawl outward on +X
    lElX = -0.35;
    lForeY = 0;
    rShX = -0.35;
    rShZ = -0.55; // sprawl outward on -X
    rElX = -0.35;
    rForeY = 0;
    lHipX = -0.05;
    rHipX = 0.08;
    lKneeX = 0.22;
    rKneeX = 0.15;
  } else if (state === 'standup') {
    const rise = Math.min(1, t);
    rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.16, 0, rise);
    rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(-Math.PI / 2, 0, rise);
    torsoX = 0;
    torsoY = 0;
    torsoZ = 0;
    lHipX = -0.5 * (1 - rise);
    rHipX = -0.5 * (1 - rise);
  }

  rig.torsoGroup.rotation.set(torsoX, torsoY, torsoZ, 'YXZ');
  rig.leftShoulder.rotation.set(lShX, lShY, lShZ, 'XYZ');
  rig.leftElbow.rotation.set(lElX, lForeY, 0, 'XYZ');
  rig.rightShoulder.rotation.set(rShX, rShY, rShZ, 'XYZ');
  rig.rightElbow.rotation.set(rElX, rForeY, 0, 'XYZ');
  rig.leftHip.rotation.set(lHipX, 0, lHipZ, 'XYZ');
  rig.leftKnee.rotation.set(lKneeX, 0, 0, 'XYZ');
  rig.rightHip.rotation.set(rHipX, 0, rHipZ, 'XYZ');
  rig.rightKnee.rotation.set(rKneeX, 0, 0, 'XYZ');

  if (moveSpeed > 0.1 && state !== 'downed' && state !== 'ko') {
    rig.headGroup.rotation.y = Math.sin(time * 4) * 0.03;
  }
  // Counter-rotate head fully so fighter always gazes dead straight forward at the target
  rig.headGroup.rotation.y -= torsoY;

  // Retarget real-life martial arts kinematics onto uploaded .glb character in character space!
  if (rig.glbInstance) {
    const glb = rig.glbInstance;

    // Hit flash on cloned GLB materials
    if (hitFlash > 0) {
      for (let i = 0; i < glb.hitFlashMaterials.length; i++) {
        const rec = glb.hitFlashMaterials[i];
        rec.mat.emissive.setHex(0xff3b2f);
        rec.mat.emissiveIntensity = Math.max(rec.baseIntensity, hitFlash * 0.65);
      }
    } else {
      for (let i = 0; i < glb.hitFlashMaterials.length; i++) {
        const rec = glb.hitFlashMaterials[i];
        rec.mat.emissive.setHex(rec.baseEmissive);
        rec.mat.emissiveIntensity = rec.baseIntensity;
      }
    }

    if (glb.hasSkeleton) {
      // 1. Pose spine/core top-down in character space (hips -> spine -> chest -> neck -> head)
      rotateGlbBoneCharSpace(glb, glb.bones.hips, torsoX * 0.1, torsoY * 0.25, torsoZ * 0.12);

      if (glb.bones.spine && glb.bones.chest) {
        rotateGlbBoneCharSpace(glb, glb.bones.spine, torsoX * 0.5, torsoY * 0.65, torsoZ * 0.55);
        rotateGlbBoneCharSpace(glb, glb.bones.chest, torsoX, torsoY, torsoZ);
      } else if (glb.bones.spine) {
        rotateGlbBoneCharSpace(glb, glb.bones.spine, torsoX, torsoY, torsoZ);
      } else if (glb.bones.chest) {
        rotateGlbBoneCharSpace(glb, glb.bones.chest, torsoX, torsoY, torsoZ);
      }

      const headCharX = rig.headGroup.rotation.x + torsoX * 0.22;
      const headCharY = moveSpeed > 0.1 && state !== 'downed' && state !== 'ko' ? Math.sin(time * 4) * 0.03 : 0;
      rotateGlbBoneCharSpace(glb, glb.bones.neck, headCharX * 0.45, headCharY * 0.55, torsoZ * 0.3);
      rotateGlbBoneCharSpace(glb, glb.bones.head, headCharX, headCharY, torsoZ * 0.15);

      // Keep clavicles/hands/feet anchored cleanly to their anatomical parents
      resetGlbBoneToRest(glb, glb.bones.leftClavicle);
      resetGlbBoneToRest(glb, glb.bones.rightClavicle);

      // 2. Retarget limb chains cleanly from neutral downward frame (zero twist / zero flip)
      _glbEuler.set(torsoX, torsoY, torsoZ, 'YXZ');
      _glbTorsoQuat.setFromEuler(_glbEuler);

      // Left arm (+X)
      _glbUpperEuler.set(lShX, lShY, lShZ, 'XYZ');
      _glbUpperQuat.setFromEuler(_glbUpperEuler);
      _glbPoseQuat.copy(_glbTorsoQuat).multiply(_glbUpperQuat);
      poseGlbLimbFromDown(glb, glb.bones.leftArm, _glbPoseQuat);

      _glbElbowEuler.set(lElX, lForeY, 0, 'XYZ');
      _glbJointQuat.setFromEuler(_glbElbowEuler);
      _glbPoseQuat.multiply(_glbJointQuat);
      poseGlbLimbFromDown(glb, glb.bones.leftForeArm, _glbPoseQuat);
      resetGlbBoneToRest(glb, glb.bones.leftHand);

      // Right arm (-X)
      _glbUpperEuler.set(rShX, rShY, rShZ, 'XYZ');
      _glbUpperQuat.setFromEuler(_glbUpperEuler);
      _glbPoseQuat.copy(_glbTorsoQuat).multiply(_glbUpperQuat);
      poseGlbLimbFromDown(glb, glb.bones.rightArm, _glbPoseQuat);

      _glbElbowEuler.set(rElX, rForeY, 0, 'XYZ');
      _glbJointQuat.setFromEuler(_glbElbowEuler);
      _glbPoseQuat.multiply(_glbJointQuat);
      poseGlbLimbFromDown(glb, glb.bones.rightForeArm, _glbPoseQuat);
      resetGlbBoneToRest(glb, glb.bones.rightHand);

      // Left leg (+X)
      _glbUpperEuler.set(lHipX, 0, lHipZ, 'XYZ');
      _glbPoseQuat.setFromEuler(_glbUpperEuler);
      poseGlbLimbFromDown(glb, glb.bones.leftUpLeg, _glbPoseQuat);

      _glbElbowEuler.set(lKneeX, 0, 0, 'XYZ');
      _glbJointQuat.setFromEuler(_glbElbowEuler);
      _glbPoseQuat.multiply(_glbJointQuat);
      poseGlbLimbFromDown(glb, glb.bones.leftLeg, _glbPoseQuat);
      resetGlbBoneToRest(glb, glb.bones.leftFoot);

      // Right leg (-X)
      _glbUpperEuler.set(rHipX, 0, rHipZ, 'XYZ');
      _glbPoseQuat.setFromEuler(_glbUpperEuler);
      poseGlbLimbFromDown(glb, glb.bones.rightUpLeg, _glbPoseQuat);

      _glbElbowEuler.set(rKneeX, 0, 0, 'XYZ');
      _glbJointQuat.setFromEuler(_glbElbowEuler);
      _glbPoseQuat.multiply(_glbJointQuat);
      poseGlbLimbFromDown(glb, glb.bones.rightLeg, _glbPoseQuat);
      resetGlbBoneToRest(glb, glb.bones.rightFoot);

      // Curl/open 3rd-person GLB hands dynamically by combat state & style
      const tpCurl =
        state === 'downed' || state === 'ko'
          ? 0.35
          : style === 2 && state !== 'block' && state !== 'capturing'
            ? 0.14
            : state === 'capturing' || state === 'block' || state === 'attack_left' || state === 'attack_right'
              ? 0.96
              : 0.72;
      applyGlbFingerCurls(glb, tpCurl, tpCurl);
    } else {
      // Unrigged original .glb: move whole fighter strictly by fighting style stance, footwork, and strike lunge
      const lungeZ =
        state === 'attack_left' || state === 'attack_right' || state === 'attack_kick'
          ? Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.28
          : 0;
      const isDownedOrKo = state === 'downed' || state === 'ko';
      glb.group.position.set(0, 0, isDownedOrKo ? 0 : lungeZ);
      glb.group.rotation.set(
        isDownedOrKo ? 0 : torsoX * 0.55,
        isDownedOrKo ? 0 : torsoY * 0.16,
        isDownedOrKo ? 0 : torsoZ * 0.25,
        'YXZ',
      );
    }
  }
}

