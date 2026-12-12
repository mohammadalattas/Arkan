import * as THREE from 'three';
import { instantiateCharacterGlb, LoadedGlbInstance } from './glbLoader';
import {
  createFabricPBRMaps,
  createLeatherPBRMaps,
  createPortraitFaceTexture,
  createSkinPBRMaps,
  createTorsoShadingMap,
  PBRMapSet,
} from './textures';
import { CharacterConfig, FighterStateKind, FightStyleId } from './types';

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
  skinMaterial: THREE.MeshPhysicalMaterial;
  pantsMaterial: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export interface FirstPersonRig {
  root: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  kickLegGroup: THREE.Group;
  shieldArc: THREE.Mesh;
  skinMaterial: THREE.MeshPhysicalMaterial;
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
}

function createLatheProfile(profile: Array<[number, number]>, segments = 20): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds portrait-accurate bare fist or stitched leather MMA glove matching Tariq (olive-gray/dark strap)
 * and Kofi (jet-black/cream-white cuff) or bare hands for Kenji & Viktor.
 */
function buildHandOrGlove(
  config: CharacterConfig,
  side: -1 | 1,
  skinMat: THREE.Material,
  gloveMat: THREE.Material,
  gloveCuffMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const g = new THREE.Group();

  if (config.hasGloves) {
    // Portrait-matched wrist cuff/velcro strap (cream-white for Kofi, dark weathered for Tariq)
    const strap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.058, 0.056, 0.088, 16)),
      gloveCuffMat,
    );
    strap.position.y = -0.022;
    strap.castShadow = true;
    g.add(strap);

    // Padded leather MMA knuckle cushion
    const padMain = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.07, 16, 14)),
      gloveMat,
    );
    padMain.scale.set(0.98, 1.16, 1.06);
    padMain.position.set(0, -0.098, 0.016);
    padMain.castShadow = true;
    g.add(padMain);

    // Reinforced knuckle bar
    const knuckleBar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.105, 12)),
      gloveMat,
    );
    knuckleBar.rotation.z = Math.PI / 2;
    knuckleBar.position.set(0, -0.145, 0.038);
    g.add(knuckleBar);

    // Exposed curled fingertips beneath MMA open-finger padding
    for (let f = 0; f < 4; f++) {
      const fx = -0.036 + f * 0.024;
      const finger = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.0115, 0.028, 6, 8)),
        skinMat,
      );
      finger.position.set(fx, -0.158, -0.012);
      finger.rotation.x = 0.72;
      g.add(finger);
    }

    // Wrapped thumb guard
    const thumb = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.018, 0.046, 6, 10)),
      gloveMat,
    );
    thumb.position.set(-side * 0.054, -0.1, 0.034);
    thumb.rotation.z = side * 0.45;
    thumb.rotation.x = -0.35;
    g.add(thumb);
  } else {
    // Bare sculpted martial artist hand/fist (Kenji & Viktor)
    const fistScale = config.id === 'western' ? 1.08 : 0.96;
    const palm = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.055 * fistScale, 14, 12)),
      skinMat,
    );
    palm.scale.set(0.96, 1.12, 0.86);
    palm.position.set(0, -0.076, 0.008);
    palm.castShadow = true;
    g.add(palm);

    for (let f = 0; f < 4; f++) {
      const fx = (-0.034 + f * 0.023) * fistScale;
      const finger = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.0125 * fistScale, 0.032, 6, 8)),
        skinMat,
      );
      finger.position.set(fx, -0.124, 0.022);
      finger.rotation.x = 1.15;
      g.add(finger);
    }

    const thumb = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.0145 * fistScale, 0.036, 6, 8)),
      skinMat,
    );
    thumb.position.set(-side * 0.046 * fistScale, -0.095, 0.036);
    thumb.rotation.z = side * 0.85;
    thumb.rotation.x = 0.35;
    g.add(thumb);
  }

  return g;
}

export function createFighterRig(
  config: CharacterConfig,
  teamColorHex: number,
  shadowTexture: THREE.Texture,
  maxAnisotropy: number,
): FighterRig {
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

  // High-resolution procedural PBR maps tuned to each portrait's exact skin, cloth, and leather tones
  const skinMaps = createSkinPBRMaps(config.skinColor, maxAnisotropy);
  const torsoAlbedo = createTorsoShadingMap(config, maxAnisotropy);
  const faceAlbedo = createPortraitFaceTexture(config, maxAnisotropy);
  const pantsMaps = createFabricPBRMaps(config.pantsColor, config.pantsAccent, maxAnisotropy);
  const beltMaps = createFabricPBRMaps(config.beltColor, 0x090a0c, maxAnisotropy);
  const gloveMaps = createLeatherPBRMaps(config.gloveColor, maxAnisotropy);
  mapSets.push(skinMaps, pantsMaps, beltMaps, gloveMaps);
  extraTextures.push(torsoAlbedo, faceAlbedo);

  const faceSkinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: faceAlbedo,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.007,
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.5,
      metalness: 0.02,
      clearcoat: 0.16,
      clearcoatRoughness: 0.42,
      sheen: 0.24,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(config.skinColor).lerp(new THREE.Color(0xff9977), 0.3),
    }),
  );

  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: skinMaps.map,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.009,
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.54,
      metalness: 0.02,
      clearcoat: 0.2,
      clearcoatRoughness: 0.4,
      sheen: 0.28,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(config.skinColor).lerp(new THREE.Color(0xff9977), 0.35),
    }),
  );

  const torsoSkinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: torsoAlbedo,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.009,
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.52,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.38,
      sheen: 0.26,
      sheenRoughness: 0.7,
      sheenColor: new THREE.Color(config.skinColor).lerp(new THREE.Color(0xff9977), 0.32),
    }),
  );

  const pantsMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: pantsMaps.map,
      bumpMap: pantsMaps.bumpMap,
      bumpScale: 0.016,
      roughnessMap: pantsMaps.roughnessMap,
      roughness: 0.9,
      metalness: 0.0,
      sheen: 0.45,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color(config.pantsColor).lerp(new THREE.Color(0xffffff), 0.22),
    }),
  );

  const pantsAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.pantsAccent,
      bumpMap: pantsMaps.bumpMap,
      bumpScale: 0.012,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  const hairMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: config.hairColor,
      roughness: 0.58,
      metalness: 0.04,
      sheen: 0.38,
      sheenRoughness: 0.46,
      sheenColor: new THREE.Color(config.hairColor).lerp(new THREE.Color(0xffffff), 0.25),
    }),
  );

  const beltMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: beltMaps.map,
      bumpMap: beltMaps.bumpMap,
      bumpScale: 0.018,
      roughness: 0.86,
      sheen: 0.26,
    }),
  );

  const gloveMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: gloveMaps.map,
      bumpMap: gloveMaps.bumpMap,
      bumpScale: 0.02,
      roughnessMap: gloveMaps.roughnessMap,
      roughness: 0.4,
      metalness: 0.08,
      clearcoat: 0.3,
      clearcoatRoughness: 0.34,
    }),
  );

  const gloveCuffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.gloveCuffColor,
      bumpMap: gloveMaps.bumpMap,
      bumpScale: 0.012,
      roughness: 0.52,
      metalness: 0.05,
    }),
  );

  const scleraMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4f2ee,
      roughness: 0.14,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
  );

  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.id === 'western' ? 0x3b6e8c : 0x221610,
      roughness: 0.18,
      metalness: 0.1,
    }),
  );

  const lipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.skinColor).lerp(new THREE.Color(0x883b36), 0.34),
      roughness: 0.46,
    }),
  );

  // Portrait-accurate body measurement tuning per character
  const shoulderW =
    config.id === 'western'
      ? 0.335
      : config.id === 'middle_eastern'
        ? 0.325
        : config.id === 'african'
          ? 0.32
          : 0.295;
  const chestScaleX =
    config.id === 'western'
      ? 1.18
      : config.id === 'middle_eastern'
        ? 1.15
        : config.id === 'african'
          ? 1.14
          : 1.05;
  const legBulk =
    config.id === 'asian'
      ? 1.06
      : config.id === 'african'
        ? 0.96
        : config.id === 'western'
          ? 1.08
          : 1.05;

  const root = new THREE.Group();

  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.55, 1.55));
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

  const ringGeo = trackGeo(new THREE.RingGeometry(0.56, 0.66, 36));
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
  bodyPivot.scale.set(...config.buildScale);
  root.add(bodyPivot);

  // Container for procedural anatomy (hidden automatically if user uploaded a Meshy .glb for this fighter)
  const proceduralGroup = new THREE.Group();
  bodyPivot.add(proceduralGroup);

  const glbInstance = instantiateCharacterGlb(config.id);
  if (glbInstance) {
    proceduralGroup.visible = false;
    bodyPivot.add(glbInstance.group);
  }

  // Sculpted Gi Pelvis & Hips
  const pelvisGeo = trackGeo(
    createLatheProfile(
      [
        [0.145, 0.8],
        [0.218, 0.86],
        [0.214, 0.96],
        [0.196, 1.04],
        [0.186, 1.07],
      ],
      22,
    ),
  );
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.scale.set(1.06, 1, 0.84);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  proceduralGroup.add(pelvis);

  // Waistband or Tied Black Belt matching exact portrait drape
  const waistBand = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.2, 0.036, 12, 28)),
    config.hasBelt ? beltMat : pantsAccentMat,
  );
  waistBand.rotation.x = Math.PI / 2;
  waistBand.scale.set(1.06, 0.85, 1);
  waistBand.position.y = 1.045;
  waistBand.castShadow = true;
  proceduralGroup.add(waistBand);

  if (config.hasBelt) {
    const knot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.082, 0.075)), beltMat);
    knot.position.set(0, 1.035, 0.19);
    knot.castShadow = true;
    proceduralGroup.add(knot);

    // Tariq's belt tails flare diagonally outward; Kofi's belt tails hang nearly vertical down the white gi
    const isDiagonal = config.id === 'middle_eastern';
    const tailAngle = isDiagonal ? 0.56 : 0.12;
    const tailOffsetX = isDiagonal ? 0.145 : 0.068;
    const tailY = isDiagonal ? 0.91 : 0.855;

    const tailL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.37, 0.02)), beltMat);
    tailL.position.set(-tailOffsetX, tailY, 0.196);
    tailL.rotation.set(-0.1, 0.08, tailAngle);
    tailL.castShadow = true;
    proceduralGroup.add(tailL);

    const tailR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.35, 0.02)), beltMat);
    tailR.position.set(tailOffsetX, tailY, 0.196);
    tailR.rotation.set(-0.08, -0.08, -tailAngle);
    tailR.castShadow = true;
    proceduralGroup.add(tailR);
  } else {
    // Gathered elastic drawstring waist detail for Kenji (orange) & Viktor (red)
    const drawCord = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.196, 0.012, 8, 24)),
      pantsAccentMat,
    );
    drawCord.rotation.x = Math.PI / 2;
    drawCord.scale.set(1.05, 0.85, 1);
    drawCord.position.y = 1.068;
    proceduralGroup.add(drawCord);
  }

  // Anatomical Torso Group pivoted at waist
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 1.05;
  proceduralGroup.add(torsoGroup);

  const torsoCoreGeo = trackGeo(
    createLatheProfile(
      [
        [0.175, 0.0],
        [0.188, 0.12],
        [0.218, 0.26],
        [0.258, 0.42],
        [0.244, 0.51],
        [0.112, 0.57],
      ],
      24,
    ),
  );
  const torsoCore = new THREE.Mesh(torsoCoreGeo, torsoSkinMat);
  torsoCore.scale.set(chestScaleX, 1, 0.75);
  torsoCore.castShadow = true;
  torsoCore.receiveShadow = true;
  torsoGroup.add(torsoCore);

  // Sculpted Pectorals
  const pecGeo = trackGeo(new THREE.SphereGeometry(0.12, 16, 14));
  [-1, 1].forEach((side) => {
    const pec = new THREE.Mesh(pecGeo, skinMat);
    pec.position.set(side * 0.118 * (chestScaleX / 1.12), 0.415, 0.13);
    pec.scale.set(1.08, 0.74, 0.56);
    pec.rotation.y = side * 0.14;
    pec.castShadow = true;
    torsoGroup.add(pec);
  });

  // Sculpted 6-Pack Abdominal Muscles
  const abGeo = trackGeo(new THREE.SphereGeometry(0.049, 12, 10));
  for (let row = 0; row < 3; row++) {
    [-1, 1].forEach((side) => {
      const ab = new THREE.Mesh(abGeo, skinMat);
      ab.position.set(side * 0.056, 0.275 - row * 0.082, 0.146 - row * 0.008);
      ab.scale.set(1.02, 0.76, 0.48);
      torsoGroup.add(ab);
    });
  }

  // Trapezius & Collarbone contour
  const traps = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.245, 0.2, 16)), skinMat);
  traps.position.set(0, 0.535, -0.018);
  traps.scale.set(chestScaleX, 1, 0.62);
  torsoGroup.add(traps);

  // Muscular Neck
  const neckGeo = trackGeo(
    createLatheProfile(
      [
        [0.098, 0.0],
        [0.082, 0.06],
        [0.079, 0.13],
      ],
      16,
    ),
  );
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 0.54, 0.01);
  neck.castShadow = true;
  torsoGroup.add(neck);

  // Portrait-Accurate Sculpted Head Group with Projected Studio Portrait Face Texture
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.64, 0.015);
  torsoGroup.add(headGroup);

  // Smooth anatomical head sphere oriented so UV u=0.5 faces directly forward (+Z)
  const craniumGeo = trackGeo(new THREE.SphereGeometry(0.144, 32, 24));
  const cranium = new THREE.Mesh(craniumGeo, faceSkinMat);
  cranium.position.set(0, 0.142, 0);
  cranium.rotation.y = -Math.PI / 2;
  cranium.scale.set(config.id === 'western' ? 0.96 : 0.92, 1.08, 1.02);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  headGroup.add(cranium);

  // Subtle sculpted jawline & ears for authentic 3D side-profile silhouette
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.028, 12, 10)), skinMat);
    ear.position.set(side * 0.128, 0.142, -0.008);
    ear.scale.set(0.42, 1.15, 0.72);
    headGroup.add(ear);
  });

  const noseRelief = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.018, 0.052, 10)), skinMat);
  noseRelief.position.set(0, 0.132, 0.144);
  noseRelief.rotation.x = 0.25;
  headGroup.add(noseRelief);

  // Keep scleraMat/irisMat/lipMat referenced cleanly (subtle depth cues)
  void scleraMat;
  void irisMat;
  void lipMat;

  // Portrait-exact Hair & Facial Hair
  if (config.hairStyle === 'full') {
    // Kenji: smooth jet-black cap with layered forward bangs
    const hairCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.143, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      hairMat,
    );
    hairCap.position.set(0, 0.165, -0.008);
    hairCap.scale.set(0.98, 1.02, 1.07);
    hairCap.castShadow = true;
    headGroup.add(hairCap);

    for (let b = -2; b <= 2; b++) {
      const lock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.054, 0.032)), hairMat);
      lock.position.set(b * 0.036, 0.214, 0.124 - Math.abs(b) * 0.012);
      lock.rotation.x = 0.22;
      headGroup.add(lock);
    }
  } else if (config.hairStyle === 'fade') {
    // Kofi: tight crisp close-cropped black fade
    const hairTop = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.14, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.46)),
      hairMat,
    );
    hairTop.position.set(0, 0.174, -0.004);
    hairTop.scale.set(0.97, 0.99, 1.04);
    hairTop.castShadow = true;
    headGroup.add(hairTop);
  } else if (config.hairStyle === 'short_blonde') {
    // Viktor: cropped textured sandy-blonde buzz cut
    const hairTop = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.144, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      hairMat,
    );
    hairTop.position.set(0, 0.172, -0.005);
    hairTop.scale.set(1.01, 1.02, 1.06);
    hairTop.castShadow = true;
    headGroup.add(hairTop);
  } else if (config.hairStyle === 'bald_beard') {
    // Tariq: cleanly shaved bald head + sculpted short jaw beard & mustache
    const jawBeard = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.112, 0.092, 0.078, 18, 1, false, -Math.PI * 0.55, Math.PI * 1.1)),
      hairMat,
    );
    jawBeard.position.set(0, 0.058, 0.044);
    headGroup.add(jawBeard);

    const mustache = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.01, 0.046, 6, 8)), hairMat);
    mustache.rotation.z = Math.PI / 2;
    mustache.position.set(0, 0.09, 0.132);
    headGroup.add(mustache);
  }

  // Sculpted Anatomical Arms
  const upperArmGeo = trackGeo(
    createLatheProfile(
      [
        [0.058, -0.32],
        [0.075, -0.22],
        [0.084, -0.14],
        [0.078, -0.05],
        [0.068, 0.0],
      ],
      16,
    ),
  );
  const forearmGeo = trackGeo(
    createLatheProfile(
      [
        [0.046, -0.27],
        [0.056, -0.18],
        [0.067, -0.08],
        [0.06, 0.0],
      ],
      16,
    ),
  );

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * shoulderW, 0.49, 0);
    torsoGroup.add(shoulder);

    const deltoid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.106, 16, 14)), skinMat);
    deltoid.scale.set(1.02, 1.14, 0.96);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(upperArmGeo, skinMat);
    upperArm.castShadow = true;
    upperArm.receiveShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.056, 12, 10)), skinMat);
    elbow.add(elbowJoint);

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.castShadow = true;
    forearm.receiveShadow = true;
    elbow.add(forearm);

    const hand = buildHandOrGlove(config, side, skinMat, gloveMat, gloveCuffMat, trackGeo);
    hand.position.y = -0.26;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Sculpted Gi Legs & Bare Anatomical Feet
  const thighGeo = trackGeo(
    createLatheProfile(
      [
        [0.092 * legBulk, -0.44],
        [0.11 * legBulk, -0.3],
        [0.126 * legBulk, -0.15],
        [0.122 * legBulk, 0.0],
      ],
      18,
    ),
  );
  const shinGeo = trackGeo(
    createLatheProfile(
      [
        [0.07 * legBulk, -0.41],
        [0.084 * legBulk, -0.28],
        [0.099 * legBulk, -0.14],
        [0.09 * legBulk, 0.0],
      ],
      18,
    ),
  );

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.138, 0.89, 0);
    proceduralGroup.add(hip);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.44;
    hip.add(knee);

    const kneeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.088 * legBulk, 14, 12)), pantsMat);
    knee.add(kneeCap);

    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.castShadow = true;
    shin.receiveShadow = true;
    knee.add(shin);

    const ankleCuff = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.073 * legBulk, 0.017, 10, 18)),
      pantsAccentMat,
    );
    ankleCuff.rotation.x = Math.PI / 2;
    ankleCuff.position.y = -0.39;
    knee.add(ankleCuff);

    const ankle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.052, 0.06, 12)), skinMat);
    ankle.position.y = -0.42;
    knee.add(ankle);

    const footMain = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.042, 0.145, 8, 12)), skinMat);
    footMain.rotation.x = Math.PI / 2;
    footMain.scale.set(1.15, 1.0, 0.68);
    footMain.position.set(0, -0.445, 0.062);
    footMain.castShadow = true;
    knee.add(footMain);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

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
    },
  };
}

/**
 * First-Person Viewmodel Rig (Forearms, Portrait-Matched MMA Gloves/Fists & Kicking Leg)
 */
export function createFirstPersonRig(
  config: CharacterConfig,
  maxAnisotropy: number,
): FirstPersonRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const mapSets: PBRMapSet[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const skinMaps = createSkinPBRMaps(config.skinColor, maxAnisotropy);
  const pantsMaps = createFabricPBRMaps(config.pantsColor, config.pantsAccent, maxAnisotropy);
  const gloveMaps = createLeatherPBRMaps(config.gloveColor, maxAnisotropy);
  mapSets.push(skinMaps, pantsMaps, gloveMaps);

  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: skinMaps.map,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.01,
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.52,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.38,
    }),
  );

  const gloveMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: gloveMaps.map,
      bumpMap: gloveMaps.bumpMap,
      bumpScale: 0.022,
      roughnessMap: gloveMaps.roughnessMap,
      roughness: 0.38,
      metalness: 0.1,
      clearcoat: 0.32,
      clearcoatRoughness: 0.32,
    }),
  );

  const gloveCuffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.gloveCuffColor,
      bumpMap: gloveMaps.bumpMap,
      bumpScale: 0.014,
      roughness: 0.5,
      metalness: 0.08,
    }),
  );

  const pantsMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: pantsMaps.map,
      bumpMap: pantsMaps.bumpMap,
      bumpScale: 0.016,
      roughness: 0.88,
      sheen: 0.4,
    }),
  );

  const root = new THREE.Group();

  const fpForearmGeo = trackGeo(
    createLatheProfile(
      [
        [0.048, -0.34],
        [0.064, -0.18],
        [0.072, -0.02],
        [0.068, 0.12],
      ],
      18,
    ),
  );

  const buildFPArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    const forearm = new THREE.Mesh(fpForearmGeo, skinMat);
    forearm.rotation.x = Math.PI / 2;
    forearm.position.z = -0.15;
    armGroup.add(forearm);

    const hand = buildHandOrGlove(config, side, skinMat, gloveMat, gloveCuffMat, trackGeo);
    hand.rotation.x = Math.PI / 2;
    hand.rotation.y = side * 0.28;
    hand.position.set(0, 0.005, -0.47);
    armGroup.add(hand);

    return armGroup;
  };

  const leftArmGroup = buildFPArm(-1);
  const rightArmGroup = buildFPArm(1);
  root.add(leftArmGroup, rightArmGroup);

  const kickLegGroup = new THREE.Group();
  const shinMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.065, 0.56, 16)),
    pantsMat,
  );
  shinMesh.rotation.x = Math.PI / 2;
  shinMesh.position.z = -0.28;
  kickLegGroup.add(shinMesh);

  const footMesh = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.045, 0.16, 8, 12)),
    skinMat,
  );
  footMesh.position.set(0, 0.04, -0.6);
  footMesh.rotation.x = 0.25;
  kickLegGroup.add(footMesh);
  kickLegGroup.visible = false;
  root.add(kickLegGroup);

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
    leftArmGroup,
    rightArmGroup,
    kickLegGroup,
    shieldArc,
    skinMaterial: skinMat,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      mapSets.forEach((ms) => ms.dispose());
    },
  };
}

/**
 * Authentic real-life martial arts First-Person Viewmodel Kinematics:
 * 1 Muay Thai (high Thai guard, slashing elbow-crosses, shin roundhouse, flying knee)
 * 2 Kung Fu Shaolin (extended lead crane guard, rapid tiger-palm thrusts, crescent kick)
 * 3 Capoeira (flowing diagonal ginga guard weave, whipping Meia Lua sweep)
 * 4 Karate (bladed lead guard + low hip hikite retraction, snapping kizami/gyaku-zuki, chambered mawashi-geri)
 */
export function animateFirstPersonRig(fp: FirstPersonRig, p: FighterAnimParams): void {
  const { state, style, stateTime, stateDuration, time, moveSpeed, hitFlash } = p;

  if (hitFlash > 0) {
    fp.skinMaterial.emissive.setHex(0xff3b2f);
    fp.skinMaterial.emissiveIntensity = hitFlash * 0.6;
  } else {
    fp.skinMaterial.emissiveIntensity = 0;
  }

  const shieldMat = fp.shieldArc.material as THREE.MeshBasicMaterial;
  shieldMat.opacity = state === 'block' ? 0.14 : 0;

  if (state === 'ko') {
    fp.root.visible = false;
    return;
  }
  fp.root.visible = true;

  const bobFreq = state === 'run' ? 12.5 : moveSpeed > 0.2 ? 8.2 : 3.4;
  const bobAmp = state === 'run' ? 0.038 : moveSpeed > 0.2 ? 0.018 : 0.01;
  const bobX = Math.cos(time * bobFreq * 0.5) * bobAmp;
  const bobY = Math.abs(Math.sin(time * bobFreq)) * bobAmp;

  let lx = -0.34;
  let ly = -0.26;
  let lz = -0.22;
  let lrx = 0.22;
  let lry = -0.22;
  let lrz = -0.16;

  let rx = 0.34;
  let ry = -0.26;
  let rz = -0.18;
  let rrx = 0.22;
  let rry = 0.22;
  let rrz = 0.16;

  if (style === 1) {
    // Muay Thai: high cheek guard with rhythmic Nak Muay bounce
    const bounce = Math.abs(Math.sin(time * 5.6)) * 0.018;
    lx = -0.25;
    ly = -0.18 + bounce;
    lz = -0.26;
    rx = 0.25;
    ry = -0.18 + bounce;
    rz = -0.23;
    lrz = -0.26;
    rrz = 0.26;
  } else if (style === 2) {
    // Shaolin Kung Fu: lead hand extended long in bridge guard, rear palm chambered at ribs
    lx = -0.21;
    ly = -0.21;
    lz = -0.4;
    lrx = 0.05;
    lry = -0.14;
    rx = 0.36;
    ry = -0.35;
    rz = -0.09;
    rrx = -0.08;
  } else if (style === 3) {
    // Capoeira: flowing Ginga diagonal weave
    const ginga = Math.sin(time * 4.5);
    lx = -0.3 + ginga * 0.14;
    ly = -0.24 + ginga * 0.06;
    lz = -0.28 + ginga * 0.08;
    lrz = -0.3 + ginga * 0.28;
    rx = 0.3 + ginga * 0.14;
    ry = -0.24 - ginga * 0.06;
    rz = -0.28 - ginga * 0.08;
    rrz = 0.3 + ginga * 0.28;
  } else {
    // Karate: crisp forward lead guard + tight low Hikite hip chamber
    lx = -0.24;
    ly = -0.22;
    lz = -0.35;
    lrx = 0.12;
    rx = 0.35;
    ry = -0.37;
    rz = -0.04;
    rrx = -0.15;
    rrz = 0.35;
  }

  const t = stateDuration > 0 ? Math.min(1, stateTime / stateDuration) : 0;
  const strikeCurve = Math.sin(Math.min(1, t * 1.25) * Math.PI);

  fp.kickLegGroup.visible = false;

  if (state === 'attack_left') {
    if (style === 1) {
      // Muay Thai: jab-elbow slash inward
      lx = THREE.MathUtils.lerp(lx, 0.02, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.09, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, -0.78, strikeCurve);
      lry = THREE.MathUtils.lerp(lry, -0.75, strikeCurve);
      lrz = THREE.MathUtils.lerp(lrz, -1.1, strikeCurve);
    } else if (style === 2) {
      // Shaolin: rapid straight spear-palm thrust
      lx = THREE.MathUtils.lerp(lx, -0.04, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.12, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, -0.88, strikeCurve);
      lrx = THREE.MathUtils.lerp(lrx, -0.18, strikeCurve);
      lrz = THREE.MathUtils.lerp(lrz, -0.25, strikeCurve);
    } else if (style === 3) {
      // Capoeira: hooking slap from low weave
      lx = THREE.MathUtils.lerp(lx, 0.14, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.14, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, -0.72, strikeCurve);
      lry = THREE.MathUtils.lerp(lry, -0.95, strikeCurve);
    } else {
      // Karate: snapping Kizami-Zuki lunge + crisp Hikite rear pull
      lx = THREE.MathUtils.lerp(lx, -0.03, strikeCurve);
      ly = THREE.MathUtils.lerp(ly, -0.1, strikeCurve);
      lz = THREE.MathUtils.lerp(lz, -0.86, strikeCurve);
      lrz = THREE.MathUtils.lerp(lrz, -1.45, strikeCurve);
      rx += 0.12 * strikeCurve;
      rz += 0.16 * strikeCurve;
    }
  } else if (state === 'attack_right') {
    if (style === 1) {
      // Muay Thai: heavy cross / horizontal Sok Tat elbow
      rx = THREE.MathUtils.lerp(rx, -0.04, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.09, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, -0.82, strikeCurve);
      rry = THREE.MathUtils.lerp(rry, 0.85, strikeCurve);
      rrz = THREE.MathUtils.lerp(rrz, 1.15, strikeCurve);
    } else if (style === 4) {
      // Karate: explosive Gyaku-Zuki corkscrew reverse punch + sharp left Hikite pull
      rx = THREE.MathUtils.lerp(rx, 0.03, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.1, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, -0.9, strikeCurve);
      rrz = THREE.MathUtils.lerp(rrz, 1.5, strikeCurve);
      lx -= 0.14 * strikeCurve;
      ly -= 0.12 * strikeCurve;
      lz += 0.2 * strikeCurve;
    } else {
      rx = THREE.MathUtils.lerp(rx, 0.04, strikeCurve);
      ry = THREE.MathUtils.lerp(ry, -0.11, strikeCurve);
      rz = THREE.MathUtils.lerp(rz, -0.84, strikeCurve);
      rrx = THREE.MathUtils.lerp(rrx, -0.06, strikeCurve);
      rrz = THREE.MathUtils.lerp(rrz, 0.85, strikeCurve);
      lx -= 0.08 * strikeCurve;
      lz += 0.08 * strikeCurve;
    }
  } else if (state === 'attack_kick') {
    const kickCurve = Math.sin(t * Math.PI);
    fp.kickLegGroup.visible = true;
    if (style === 1) {
      // Muay Thai horizontal shin roundhouse whip
      fp.kickLegGroup.position.set(
        THREE.MathUtils.lerp(0.42, -0.14, kickCurve),
        THREE.MathUtils.lerp(-0.46, -0.14, kickCurve),
        THREE.MathUtils.lerp(-0.1, -0.62, kickCurve),
      );
      fp.kickLegGroup.rotation.set(0.18 * kickCurve, THREE.MathUtils.lerp(-0.8, 0.55, kickCurve), 0.72 * kickCurve);
    } else if (style === 3) {
      // Capoeira sweeping low-to-high Meia Lua arc
      fp.kickLegGroup.position.set(
        THREE.MathUtils.lerp(-0.45, 0.42, t),
        THREE.MathUtils.lerp(-0.48, -0.12, kickCurve),
        THREE.MathUtils.lerp(-0.12, -0.64, kickCurve),
      );
      fp.kickLegGroup.rotation.set(0.28 * kickCurve, THREE.MathUtils.lerp(0.75, -0.75, t), -0.55 * kickCurve);
    } else {
      // Karate chambered Mawashi-Geri / Shaolin crescent snap
      const chamber = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
      const snap = Math.pow(Math.max(0, Math.sin(t * Math.PI)), 1.4);
      fp.kickLegGroup.position.set(
        THREE.MathUtils.lerp(0.32, -0.05, snap),
        THREE.MathUtils.lerp(-0.56, -0.14, chamber),
        THREE.MathUtils.lerp(-0.08, -0.62, snap),
      );
      fp.kickLegGroup.rotation.set(
        THREE.MathUtils.lerp(-0.45, 0.25, snap),
        THREE.MathUtils.lerp(-0.35, 0.35, snap),
        0.3 * snap,
      );
    }
    ly -= 0.1 * kickCurve;
    ry -= 0.1 * kickCurve;
  } else if (state === 'block') {
    lx = -0.15;
    ly = -0.13;
    lz = -0.34;
    lrx = 0.65;
    lry = -0.45;
    lrz = -0.55;

    rx = 0.15;
    ry = -0.13;
    rz = -0.34;
    rrx = 0.65;
    rry = 0.45;
    rrz = 0.55;
  } else if (state === 'capturing') {
    const tense = Math.sin(time * 24) * 0.012;
    lx = -0.14 + tense;
    ly = -0.15;
    lz = -0.58;
    lrx = 0.05;
    lry = -0.35;
    rx = 0.14 - tense;
    ry = -0.15;
    rz = -0.58;
    rrx = 0.05;
    rry = 0.35;
  } else if (state === 'breaking') {
    const snap = Math.sin(t * Math.PI);
    lx = -0.14 - snap * 0.22;
    ly = -0.15 + snap * 0.16;
    lz = -0.62;
    rx = 0.14 + snap * 0.22;
    ry = -0.15 - snap * 0.2;
    rz = -0.62;
    lrz = -0.8 * snap;
    rrz = 0.8 * snap;
  } else if (state === 'captured') {
    const shake = Math.sin(time * 28) * 0.04;
    lx = -0.2 + shake;
    ly = -0.22;
    lz = -0.52;
    rx = 0.2 - shake;
    ry = -0.22;
    rz = -0.52;
  } else if (state === 'jump_attack') {
    lx = -0.25;
    ly = -0.12;
    lz = -0.48;
    rx = 0.25;
    ry = -0.12;
    rz = -0.48;
    fp.kickLegGroup.visible = true;
    fp.kickLegGroup.position.set(0.08, -0.3, -0.46);
    fp.kickLegGroup.rotation.set(-0.28, 0, 0);
  } else if (state === 'downed') {
    lx = -0.34;
    ly = -0.32;
    lz = -0.28;
    rx = 0.34;
    ry = -0.32;
    rz = -0.28;
  }

  fp.leftArmGroup.position.set(lx + bobX, ly - bobY, lz);
  fp.leftArmGroup.rotation.set(lrx, lry, lrz);

  fp.rightArmGroup.position.set(rx + bobX, ry - bobY, rz);
  fp.rightArmGroup.rotation.set(rrx, rry, rrz);
}

/**
 * Full-Body Realistic Real-Life Martial Arts Kinematics for all 4 styles!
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
  rig.torsoGroup.rotation.set(0, 0, 0);
  rig.headGroup.rotation.set(aimHead ? -0.1 : 0.05, 0, 0);

  let lShX = -0.95;
  let lShZ = -0.22;
  let lElX = -1.45;
  let rShX = -1.05;
  let rShZ = 0.22;
  let rElX = -1.55;
  let torsoY = 0;
  let torsoX = 0.06;
  let torsoZ = 0;
  let lHipX = -0.18;
  let lHipZ = -0.06;
  let lKneeX = 0.25;
  let rHipX = 0.16;
  let rHipZ = 0.06;
  let rKneeX = 0.22;

  const breath = Math.sin(time * 4.2) * 0.04;

  // Authentic real-life martial arts stances
  if (style === 1) {
    // 1. MUAY THAI: Tall upright Nak Muay stance, high hands framing temples, rhythmic lead-leg shin-check bounce
    const thaiBeat = Math.max(0, Math.sin(time * 5.4));
    lShX = -1.38 + breath;
    rShX = -1.42 - breath;
    lElX = -1.72;
    rElX = -1.76;
    lShZ = -0.16;
    rShZ = 0.16;
    torsoY = 0.14;
    torsoX = 0.03;
    lHipX = -0.22 - thaiBeat * 0.24; // rhythmic front shin check tap!
    lKneeX = 0.28 + thaiBeat * 0.32;
    rHipX = 0.14;
    rKneeX = 0.2;
    rig.bodyPivot.position.y += thaiBeat * 0.05;
  } else if (style === 2) {
    // 2. KUNG FU SHAOLIN: Low rooted Bow/Horse stance, extended lead crane bridge, rear chambered palm
    lShX = -1.18;
    lElX = -0.45;
    lShZ = -0.26;
    rShX = -0.35;
    rElX = -1.85;
    rShZ = 0.34;
    torsoY = 0.42;
    torsoX = 0.12;
    rig.bodyPivot.position.y -= 0.11;
    lHipX = -0.48;
    lHipZ = -0.22;
    lKneeX = 0.66;
    rHipX = 0.28;
    rHipZ = 0.22;
    rKneeX = 0.52;
  } else if (style === 3) {
    // 3. CAPOEIRA: Continuous triangular Ginga footwork & diagonal protective arm weave
    const ginga = Math.sin(time * 4.6);
    const gingaAbs = Math.abs(ginga);
    torsoY = ginga * 0.46;
    torsoZ = -ginga * 0.14;
    torsoX = 0.16 + gingaAbs * 0.08;
    rig.bodyPivot.position.x = ginga * 0.16;
    rig.bodyPivot.position.y -= 0.07 + gingaAbs * 0.06;
    lShX = -0.95 + ginga * 0.45;
    lShZ = 0.18 + ginga * 0.3;
    lElX = -1.35;
    rShX = -0.95 - ginga * 0.45;
    rShZ = -0.18 + ginga * 0.3;
    rElX = -1.35;
    lHipX = -0.32 + ginga * 0.42;
    rHipX = -0.32 - ginga * 0.42;
    lHipZ = -0.18;
    rHipZ = 0.18;
    lKneeX = 0.52;
    rKneeX = 0.52;
  } else {
    // 4. KARATE: Bladed Zenkutsu-dachi front stance + crisp Hikite rear fist chambered tight to ribs
    lShX = -1.08;
    lElX = -0.92;
    lShZ = -0.12;
    rShX = 0.22; // pulled cleanly back at hip (Hikite)
    rElX = -1.85;
    rShZ = 0.18;
    torsoY = 0.48;
    torsoX = 0.08;
    rig.bodyPivot.position.y -= 0.08;
    lHipX = -0.42;
    rHipX = 0.36;
    lKneeX = 0.54;
    rKneeX = 0.24;
  }

  if (state === 'move' || state === 'run') {
    const freq = state === 'run' ? 13.5 : 8.5;
    const stride = state === 'run' ? 0.72 : 0.44;
    const cycle = Math.sin(time * freq);
    lHipX = cycle * stride;
    rHipX = -cycle * stride;
    lKneeX = Math.max(0.1, -cycle * stride * 0.9 + 0.25);
    rKneeX = Math.max(0.1, cycle * stride * 0.9 + 0.25);
    torsoX = state === 'run' ? 0.28 : 0.12;
    rig.bodyPivot.position.y += Math.abs(Math.cos(time * freq)) * (state === 'run' ? 0.08 : 0.04);
    if (state === 'run') {
      lShX = -0.6 - cycle * 0.55;
      rShX = -0.6 + cycle * 0.55;
      lElX = -1.3;
      rElX = -1.3;
    }
  }

  const t = stateDuration > 0 ? Math.min(1, stateTime / stateDuration) : 0;
  const punchCurve = Math.sin(Math.min(1, t * 1.25) * Math.PI);

  if (state === 'attack_left') {
    const headLift = aimHead ? -0.34 : 0.04;
    if (style === 1) {
      // Muay Thai stepping jab-elbow slash
      torsoY = -0.72 * punchCurve;
      torsoX = 0.16 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.62 + headLift, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.78, punchCurve); // bent elbow slash!
      lShZ = THREE.MathUtils.lerp(lShZ, 0.42, punchCurve);
      rShX = -1.38;
      rElX = -1.75;
    } else if (style === 4) {
      // Karate Kizami-Zuki lunge punch + Hikite rear retraction
      torsoY = -0.66 * punchCurve;
      torsoX = 0.18 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.64 + headLift, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.04, punchCurve);
      rShX = 0.38;
      rElX = -1.9;
    } else {
      torsoY = -0.58 * punchCurve;
      torsoX = 0.14 * punchCurve;
      lShX = THREE.MathUtils.lerp(lShX, -1.6 + headLift, punchCurve);
      lElX = THREE.MathUtils.lerp(lElX, -0.06, punchCurve);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.15, punchCurve);
      rShX = -1.1;
      rElX = -1.65;
    }
  } else if (state === 'attack_right') {
    const headLift = aimHead ? -0.36 : 0.04;
    if (style === 1) {
      // Muay Thai horizontal cross-elbow
      torsoY = 0.78 * punchCurve;
      torsoX = 0.2 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.64 + headLift, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.68, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.45, punchCurve);
      lShX = -1.38;
      lElX = -1.75;
    } else if (style === 4) {
      // Karate Gyaku-Zuki full hip-snap reverse punch + sharp left Hikite pull
      torsoY = 0.82 * punchCurve;
      torsoX = 0.22 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.68 + headLift, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.03, punchCurve);
      lShX = 0.36 * punchCurve;
      lElX = -1.9;
    } else {
      torsoY = 0.65 * punchCurve;
      torsoX = 0.18 * punchCurve;
      rShX = THREE.MathUtils.lerp(rShX, -1.65 + headLift, punchCurve);
      rElX = THREE.MathUtils.lerp(rElX, -0.05, punchCurve);
      rShZ = THREE.MathUtils.lerp(rShZ, -0.15, punchCurve);
      lShX = -1.1;
      lElX = -1.65;
    }
  } else if (state === 'attack_kick') {
    const kickCurve = Math.sin(t * Math.PI);
    const highAngle = aimHead ? -1.92 : -1.32;

    if (style === 1) {
      // Muay Thai Full-Hip Shin Roundhouse (torso leans away, rear arm whips down for counter-torque!)
      torsoX = -0.22 * kickCurve;
      torsoZ = -0.46 * kickCurve;
      torsoY = -0.82 * kickCurve;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle, kickCurve);
      rHipZ = 0.62 * kickCurve;
      rKneeX = THREE.MathUtils.lerp(0.75, 0.08, kickCurve);
      rShX = 0.65 * kickCurve; // Muay Thai counter-swing arm!
      rElX = -0.25;
      lShX = -1.42;
      lElX = -1.75;
    } else if (style === 2) {
      // Shaolin High Outside Crescent Kick (upright core, high sweeping leg)
      torsoX = -0.18 * kickCurve;
      torsoY = -0.55 * kickCurve;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle - 0.15, kickCurve);
      rHipZ = Math.sin(t * Math.PI * 2) * 0.45;
      rKneeX = 0.08;
      lShX = -1.45;
      rShX = -1.1;
    } else if (style === 3) {
      // Capoeira Meia Lua de Compasso: torso dips low toward floor while whipping spinning heel 360°!
      rig.bodyPivot.position.y -= 0.36 * kickCurve;
      torsoX = 0.92 * kickCurve;
      rig.bodyPivot.rotation.y = t * Math.PI * 2;
      rHipX = THREE.MathUtils.lerp(0.1, -1.75, kickCurve);
      rHipZ = 0.5 * kickCurve;
      rKneeX = 0.06;
      lShX = -1.65; // bracing hands near ground
      rShX = -1.45;
      lElX = -0.25;
      rElX = -0.25;
    } else {
      // Karate Chambered Mawashi-Geri: fast knee chamber -> sharp whip snap -> recoil!
      const snap = t < 0.3 ? 0 : t < 0.72 ? Math.sin(((t - 0.3) / 0.42) * Math.PI) : 0;
      torsoZ = -0.34 * kickCurve;
      torsoY = -0.62 * kickCurve;
      rHipX = THREE.MathUtils.lerp(0.1, highAngle, kickCurve);
      rHipZ = 0.44 * kickCurve;
      rKneeX = THREE.MathUtils.lerp(1.45, 0.04, snap);
      lShX = -1.25;
      rShX = -1.15;
    }
    lHipX = 0.12;
    lKneeX = 0.16;
  } else if (state === 'block') {
    torsoX = 0.16;
    torsoY = 0;
    lShX = -1.55;
    lShZ = 0.34;
    lElX = -1.85;
    rShX = -1.55;
    rShZ = -0.34;
    rElX = -1.85;
    lHipX = -0.3;
    rHipX = -0.15;
    lKneeX = 0.45;
    rKneeX = 0.35;
    rig.bodyPivot.position.y -= 0.08;
  } else if (state === 'jump_attack') {
    if (style === 1) {
      // Flying Thai Knee
      torsoX = 0.35;
      lShX = -1.4;
      rShX = -1.4;
      lElX = -1.5;
      rElX = -1.5;
      rHipX = -1.65;
      rKneeX = 1.9;
      lHipX = -0.35;
      lKneeX = 0.6;
    } else if (style === 3) {
      // Capoeira Armada Pulada spinning aerial kick
      rig.bodyPivot.rotation.y = t * Math.PI * 2;
      torsoX = 0.25;
      rHipX = -1.45;
      rKneeX = 0.1;
      lHipX = -0.85;
      lKneeX = 1.1;
    } else {
      // Dragon/Tobi-Geri flying jump stomp
      torsoX = 0.42;
      lShX = -1.8;
      rShX = -1.8;
      lElX = -0.6;
      rElX = -0.6;
      lHipX = -1.15;
      lKneeX = 1.25;
      rHipX = -0.55;
      rKneeX = 0.3;
    }
  } else if (state === 'jump_back') {
    torsoX = -0.35;
    rig.bodyPivot.rotation.x = -t * Math.PI * 2;
    lHipX = -0.7;
    rHipX = -0.7;
    lKneeX = 1.2;
    rKneeX = 1.2;
  } else if (state === 'capturing') {
    torsoX = 0.24;
    torsoY = 0.15;
    lShX = -1.35;
    lShZ = 0.22;
    lElX = -0.85;
    rShX = -1.35;
    rShZ = -0.22;
    rElX = -0.85;
  } else if (state === 'breaking') {
    const snap = Math.sin(t * Math.PI);
    torsoX = 0.32;
    torsoY = -0.85 * snap;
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
    lShZ = -0.55;
    lElX = -0.35;
    rShX = -0.35;
    rShZ = 0.55;
    rElX = -0.35;
    lHipX = -0.05;
    rHipX = 0.08;
    lKneeX = 0.22;
    rKneeX = 0.15;
  } else if (state === 'standup') {
    const rise = Math.min(1, t);
    rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.16, 0, rise);
    rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(-Math.PI / 2, 0, rise);
    lHipX = -0.5 * (1 - rise);
    rHipX = -0.5 * (1 - rise);
  }

  rig.torsoGroup.rotation.set(torsoX, torsoY, torsoZ);
  rig.leftShoulder.rotation.set(lShX, 0, lShZ);
  rig.leftElbow.rotation.set(lElX, 0, 0);
  rig.rightShoulder.rotation.set(rShX, 0, rShZ);
  rig.rightElbow.rotation.set(rElX, 0, 0);
  rig.leftHip.rotation.set(lHipX, 0, lHipZ);
  rig.leftKnee.rotation.set(lKneeX, 0, 0);
  rig.rightHip.rotation.set(rHipX, 0, rHipZ);
  rig.rightKnee.rotation.set(rKneeX, 0, 0);

  if (moveSpeed > 0.1 && state !== 'downed' && state !== 'ko') {
    rig.headGroup.rotation.y = Math.sin(time * 4) * 0.04;
  }

  // Retarget real-life martial arts kinematics directly onto uploaded Meshy .glb model!
  if (rig.glbInstance) {
    const glb = rig.glbInstance;
    if (glb.hasSkeleton) {
      const applyBoneOffset = (
        bone: THREE.Bone | undefined,
        rx: number,
        ry: number,
        rz: number,
      ) => {
        if (!bone) return;
        const rest = glb.restQuats.get(bone);
        if (!rest) return;
        _glbEuler.set(rx, ry, rz, 'XYZ');
        _glbDeltaQuat.setFromEuler(_glbEuler);
        bone.quaternion.copy(rest).multiply(_glbDeltaQuat);
      };

      applyBoneOffset(glb.bones.spine, torsoX * 0.55, torsoY * 0.55, torsoZ * 0.55);
      applyBoneOffset(glb.bones.chest, torsoX * 0.45, torsoY * 0.45, torsoZ * 0.45);
      applyBoneOffset(glb.bones.head, rig.headGroup.rotation.x, rig.headGroup.rotation.y, 0);
      applyBoneOffset(glb.bones.leftArm, lShX * 0.65, 0, lShZ * 0.65);
      applyBoneOffset(glb.bones.leftForeArm, lElX * 0.65, 0, 0);
      applyBoneOffset(glb.bones.rightArm, rShX * 0.65, 0, rShZ * 0.65);
      applyBoneOffset(glb.bones.rightForeArm, rElX * 0.65, 0, 0);
      applyBoneOffset(glb.bones.leftUpLeg, lHipX * 0.7, 0, lHipZ * 0.6);
      applyBoneOffset(glb.bones.leftLeg, lKneeX * 0.75, 0, 0);
      applyBoneOffset(glb.bones.rightUpLeg, rHipX * 0.7, 0, rHipZ * 0.6);
      applyBoneOffset(glb.bones.rightLeg, rKneeX * 0.75, 0, 0);
    } else {
      // Unrigged Meshy static sculpt: dynamic whole-body combat lean, lunge, weave & strike rotation
      const lungeZ =
        state === 'attack_left' || state === 'attack_right' || state === 'attack_kick'
          ? Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.28
          : 0;
      glb.group.position.set(0, 0, lungeZ);
      glb.group.rotation.set(torsoX * 0.75, torsoY * 0.8, torsoZ * 0.75);
    }
  }
}

const _glbEuler = new THREE.Euler();
const _glbDeltaQuat = new THREE.Quaternion();
