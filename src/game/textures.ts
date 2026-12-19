import * as THREE from 'three';
import { CanvasMediaFrame, loadCanvasMedia } from './animatedCanvasMedia';
import { isSafeHttpsMediaUrl, normalizeFlexibleHttpsUrl } from './mediaUrl';
import { ArenaId, CharacterConfig, SponsoredAd } from './types';

function createCanvas(width = 512, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor = true,
  repeatX = 1,
  repeatY = repeatX,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (repeatX > 1 || repeatY > 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a crisp Tangent-Space RGB Normal Map
 * via a wrap-aware 3x3 Sobel operator so skin pores, leather pebble grain,
 * fabric weaves, asphalt cracks, and sand ripples catch directional specular light realistically.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = repeatX,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = createCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return finalizeTexture(outCanvas, anisotropy, false, repeatX, repeatY);
}

export interface DynamicCanvasTexture {
  texture: THREE.CanvasTexture;
  update: (dt: number) => void;
  dispose: () => void;
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  frame: CanvasMediaFrame,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const iw = frame.width;
  const ih = frame.height;
  if (!iw || !ih) {
    ctx.drawImage(frame.source, dx, dy, dw, dh);
    return;
  }
  const scale = Math.min(dw / iw, dh / ih);
  const rw = iw * scale;
  const rh = ih * scale;
  const rx = dx + (dw - rw) / 2;
  const ry = dy + (dh - rh) / 2;
  ctx.drawImage(frame.source, rx, ry, rw, rh);
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  frame: CanvasMediaFrame,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const iw = frame.width;
  const ih = frame.height;
  if (!iw || !ih) {
    ctx.drawImage(frame.source, dx, dy, dw, dh);
    return;
  }
  const srcRatio = iw / ih;
  const dstRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (srcRatio > dstRatio) {
    sw = ih * dstRatio;
    sx = (iw - sw) / 2;
  } else if (srcRatio < dstRatio) {
    sh = iw / dstRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(frame.source, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawImageFit(
  ctx: CanvasRenderingContext2D,
  frame: CanvasMediaFrame,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const iw = frame.width;
  const ih = frame.height;
  if (!iw || !ih) {
    ctx.drawImage(frame.source, dx, dy, dw, dh);
    return;
  }
  const srcRatio = iw / ih;
  const dstRatio = dw / dh;
  const ratioDiff = Math.max(srcRatio / dstRatio, dstRatio / srcRatio);
  // Use cover when proportions are reasonably close; contain when very wide/tall so emblems/text aren't cropped
  if (ratioDiff <= 1.65) {
    drawImageCover(ctx, frame, dx, dy, dw, dh);
  } else {
    drawImageContain(ctx, frame, dx, dy, dw, dh);
  }
}

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Builds an arena-calibrated equirectangular IBL environment texture via PMREMGenerator
 * so sweaty skin, leather MMA gloves, steel ring hardware, polished marble, and wet asphalt
 * reflect authentic stadium light banks, dusk skies, or sunset horizons.
 */
export function createArenaEnvironmentMap(
  arenaId: ArenaId,
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const w = 512;
  const h = 256;
  const [canvas, ctx] = createCanvas(w, h);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (arenaId === 'ring') {
    skyGrad.addColorStop(0, '#0a0f1d');
    skyGrad.addColorStop(0.45, '#172036');
    skyGrad.addColorStop(0.55, '#1c1917');
    skyGrad.addColorStop(1, '#0b0d12');
  } else if (arenaId === 'street') {
    skyGrad.addColorStop(0, '#0f172a');
    skyGrad.addColorStop(0.38, '#283655');
    skyGrad.addColorStop(0.5, '#643828');
    skyGrad.addColorStop(0.56, '#1f232b');
    skyGrad.addColorStop(1, '#0c0e13');
  } else if (arenaId === 'mall') {
    skyGrad.addColorStop(0, '#f8fafc');
    skyGrad.addColorStop(0.32, '#dbeafe');
    skyGrad.addColorStop(0.52, '#cbd5e1');
    skyGrad.addColorStop(0.75, '#78716c');
    skyGrad.addColorStop(1, '#44403c');
  } else if (arenaId === 'town') {
    // Bright sunlit martial-arts town village
    skyGrad.addColorStop(0, '#4a90d9');
    skyGrad.addColorStop(0.32, '#93c5fd');
    skyGrad.addColorStop(0.49, '#e0f2fe');
    skyGrad.addColorStop(0.54, '#86a374');
    skyGrad.addColorStop(0.78, '#6b7e55');
    skyGrad.addColorStop(1, '#4a563b');
  } else {
    // Sunset beach
    skyGrad.addColorStop(0, '#1e3a5f');
    skyGrad.addColorStop(0.3, '#c2410c');
    skyGrad.addColorStop(0.48, '#fbbf24');
    skyGrad.addColorStop(0.54, '#0e7490');
    skyGrad.addColorStop(0.78, '#926c43');
    skyGrad.addColorStop(1, '#573d24');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft studio/arena overhead specular light banks
  const addLightPanel = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rgbaCore: string,
    rgbaEdge: string,
  ) => {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, rgbaCore);
    g.addColorStop(0.45, rgbaEdge);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  if (arenaId === 'ring') {
    for (let i = 0; i < 6; i++) {
      const lx = (i + 0.5) * (w / 6);
      addLightPanel(lx, 52, 42, 22, 'rgba(255,248,232,0.52)', 'rgba(253,224,172,0.16)');
    }
    addLightPanel(w * 0.25, 112, 48, 20, 'rgba(96,165,250,0.28)', 'rgba(59,130,246,0.08)');
    addLightPanel(w * 0.75, 112, 48, 20, 'rgba(251,146,60,0.28)', 'rgba(249,115,22,0.08)');
  } else if (arenaId === 'street') {
    for (let i = 0; i < 4; i++) {
      addLightPanel((i + 0.5) * (w / 4), 86, 38, 26, 'rgba(255,214,153,0.48)', 'rgba(245,158,11,0.14)');
    }
    addLightPanel(w * 0.18, 56, 60, 28, 'rgba(147,197,253,0.26)', 'rgba(59,130,246,0.06)');
  } else if (arenaId === 'mall') {
    for (let i = 0; i < 5; i++) {
      addLightPanel((i + 0.5) * (w / 5), 42, 44, 18, 'rgba(255,255,255,0.46)', 'rgba(226,232,240,0.18)');
    }
  } else if (arenaId === 'town') {
    addLightPanel(w * 0.28, 62, 66, 48, 'rgba(255,252,235,0.62)', 'rgba(253,230,138,0.18)');
    addLightPanel(w * 0.72, 74, 58, 28, 'rgba(224,242,254,0.34)', 'rgba(147,197,253,0.10)');
  } else {
    addLightPanel(w * 0.36, 112, 54, 48, 'rgba(255,251,220,0.56)', 'rgba(251,191,36,0.22)');
    addLightPanel(w * 0.72, 68, 70, 32, 'rgba(254,215,170,0.32)', 'rgba(251,146,60,0.10)');
  }

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.colorSpace = THREE.SRGBColorSpace;
  equirect.mapping = THREE.EquirectangularReflectionMapping;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(equirect).texture;
  equirect.dispose();
  pmrem.dispose();
  return envTex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256);
  const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.84)');
  grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.48)');
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.14)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates high-resolution realistic human skin PBR maps:
 * - Albedo with longitudinal muscle belly/groove shading, subsurface warmth, dermal veins & pores
 * - Fine micro-pore, hair-follicle, knuckle/wrist crease bump + Sobel tangent-space normalMap
 * - Sweat/skin-oil specular roughness variation map
 */
export function createSkinPBRMaps(baseHex: number, anisotropy: number): PBRMapSet {
  const size = 256;
  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);
  const lum = (0.299 * rBase + 0.587 * gBase + 0.114 * bBase) / 255;

  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = lum < 0.25 ? '#c8c8c8' : '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Longitudinal anatomical muscle-belly & extensor tendon striations
  const muscleBands = 4;
  for (let m = 0; m < muscleBands; m++) {
    const cx = ((m + 0.5) / muscleBands) * size;
    const bandW = size / muscleBands;
    const mg = aCtx.createLinearGradient(cx - bandW * 0.5, 0, cx + bandW * 0.5, 0);
    const grooveDark = 0.78;
    const ridgeLift = lum < 0.25 ? 1.22 : 1.09;
    mg.addColorStop(
      0,
      `rgba(${Math.round(rBase * grooveDark)}, ${Math.round(gBase * grooveDark)}, ${Math.round(bBase * grooveDark)}, 0.34)`,
    );
    mg.addColorStop(
      0.5,
      `rgba(${Math.min(255, Math.round(rBase * ridgeLift + 8))}, ${Math.min(255, Math.round(gBase * ridgeLift + 5))}, ${Math.min(255, Math.round(bBase * ridgeLift + 3))}, 0.22)`,
    );
    mg.addColorStop(
      1,
      `rgba(${Math.round(rBase * grooveDark)}, ${Math.round(gBase * grooveDark)}, ${Math.round(bBase * grooveDark)}, 0.34)`,
    );
    aCtx.fillStyle = mg;
    aCtx.fillRect(cx - bandW * 0.5, 0, bandW, size);

    const bg = bCtx.createLinearGradient(cx - bandW * 0.5, 0, cx + bandW * 0.5, 0);
    bg.addColorStop(0, 'rgba(98,98,98,0.28)');
    bg.addColorStop(0.5, 'rgba(154,154,154,0.24)');
    bg.addColorStop(1, 'rgba(98,98,98,0.28)');
    bCtx.fillStyle = bg;
    bCtx.fillRect(cx - bandW * 0.5, 0, bandW, size);
  }

  // Natural hemoglobin warmth around knuckles/joints & subtle darker sun-exposed forearm tone
  const distalGrad = aCtx.createLinearGradient(0, 0, 0, size);
  distalGrad.addColorStop(0, `rgba(${Math.min(255, rBase + 22)}, ${Math.max(0, gBase - 2)}, ${Math.max(0, bBase - 8)}, 0.22)`);
  distalGrad.addColorStop(0.45, 'rgba(0,0,0,0)');
  distalGrad.addColorStop(1, `rgba(${Math.max(0, rBase - 14)}, ${Math.max(0, gBase - 12)}, ${Math.max(0, bBase - 9)}, 0.18)`);
  aCtx.fillStyle = distalGrad;
  aCtx.fillRect(0, 0, size, size);

  // Soft subsurface dermal mottling + subtle natural skin oil variation
  for (let i = 0; i < 64; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 8 + Math.random() * 22;
    const warm = i % 2 === 0;
    const g = aCtx.createRadialGradient(x, y, 1, x, y, rad);
    if (warm) {
      g.addColorStop(
        0,
        `rgba(${Math.min(255, rBase + 24)}, ${Math.max(0, gBase - 2)}, ${Math.max(0, bBase - 10)}, 0.13)`,
      );
    } else {
      g.addColorStop(
        0,
        `rgba(${Math.max(0, rBase - 16)}, ${Math.max(0, gBase - 13)}, ${Math.min(255, bBase + 5)}, 0.12)`,
      );
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    if (i % 3 === 0) {
      const rg = rCtx.createRadialGradient(x, y, 1, x, y, rad * 0.85);
      rg.addColorStop(0, 'rgba(182, 182, 182, 0.28)');
      rg.addColorStop(1, 'rgba(218, 218, 218, 0)');
      rCtx.fillStyle = rg;
      rCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  // Subtle branching anatomical veins
  const veinAlpha = lum < 0.22 ? 0.16 : 0.1;
  aCtx.strokeStyle = `rgba(${Math.max(0, Math.round(rBase * 0.68))}, ${Math.max(0, Math.round(gBase * 0.84))}, ${Math.min(255, Math.round(bBase * 1.14 + 12))}, ${veinAlpha})`;
  aCtx.lineWidth = 1.4;
  bCtx.strokeStyle = 'rgba(164,164,164,0.24)';
  bCtx.lineWidth = 1.5;
  for (let v = 0; v < 6; v++) {
    let vx = (v / 6) * size + Math.random() * 18;
    let vy = 0;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(vx, vy);
    bCtx.moveTo(vx, vy);
    for (let s = 0; s < 8; s++) {
      vx += (Math.random() - 0.5) * 12;
      vy += size / 8;
      aCtx.lineTo(vx, vy);
      bCtx.lineTo(vx, vy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  // Organic dermal pores
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const pore = Math.random() > 0.44;
    const rad = 0.65 + Math.random() * 0.65;
    bCtx.fillStyle = pore ? 'rgba(94,94,94,0.34)' : 'rgba(166,166,166,0.28)';
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();

    if (i % 4 === 0) {
      const delta = pore ? -8 : 7;
      aCtx.fillStyle = `rgba(${THREE.MathUtils.clamp(rBase + delta, 0, 255)}, ${THREE.MathUtils.clamp(gBase + delta, 0, 255)}, ${THREE.MathUtils.clamp(bBase + delta, 0, 255)}, 0.16)`;
      aCtx.beginPath();
      aCtx.arc(x, y, rad * 1.15, 0, Math.PI * 2);
      aCtx.fill();
    }
  }

  // Realistic knuckle/wrist skin crease micro-folds
  bCtx.strokeStyle = 'rgba(96,96,96,0.3)';
  bCtx.lineWidth = 0.9;
  aCtx.strokeStyle = `rgba(${Math.max(0, rBase - 20)}, ${Math.max(0, gBase - 16)}, ${Math.max(0, bBase - 14)}, 0.12)`;
  aCtx.lineWidth = 0.7;
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const dx = (Math.random() - 0.5) * 16;
    const dy = (Math.random() - 0.5) * 4;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + dx, y + dy);
    bCtx.stroke();
    if (i % 2 === 0) {
      aCtx.beginPath();
      aCtx.moveTo(x, y);
      aCtx.lineTo(x + dx, y + dy);
      aCtx.stroke();
    }
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.5, anisotropy, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates woven cotton athletic hand-wrap / wrist-tape / Muay Thai ankle-wrap PBR maps
 */
export function createWristWrapPBRMaps(
  baseHex: number,
  stripeHex: number,
  anisotropy: number,
): PBRMapSet {
  const size = 256;
  const baseColor = new THREE.Color(baseHex);
  const stripeColor = new THREE.Color(stripeHex);
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `#${baseColor.getHexString()}`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  // Overlapping spiral bandage wrap bands
  for (let y = 0; y < size; y += 28) {
    const grad = aCtx.createLinearGradient(0, y, 0, y + 28);
    grad.addColorStop(0, 'rgba(0,0,0,0.22)');
    grad.addColorStop(0.15, 'rgba(255,255,255,0.08)');
    grad.addColorStop(0.85, 'rgba(0,0,0,0.04)');
    grad.addColorStop(1, 'rgba(0,0,0,0.26)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, y, size, 28);

    const bGrad = bCtx.createLinearGradient(0, y, 0, y + 28);
    bGrad.addColorStop(0, '#505050');
    bGrad.addColorStop(0.2, '#a8a8a8');
    bGrad.addColorStop(0.85, '#868686');
    bGrad.addColorStop(1, '#484848');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, size, 28);
  }

  // Accent tape trim stripe
  aCtx.fillStyle = `#${stripeColor.getHexString()}`;
  aCtx.fillRect(0, size * 0.42, size, 12);

  // Fine cotton gauze weave
  for (let i = 0; i < size; i += 4) {
    bCtx.fillStyle = 'rgba(255,255,255,0.14)';
    bCtx.fillRect(i, 0, 1, size);
    bCtx.fillRect(0, i, size, 1);
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 2);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 2);
  const normalMap = heightCanvasToNormalTexture(bumpC, 2.2, anisotropy, 1, 2);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 2);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates character-accurate painted anatomical torso shading texture (collarbone, pectorals,
 * sternum shadow, serratus ribs, and defined abdominal striations matching each fighter's portrait).
 * Aligned with sculpted torso UVs where u = 0.5 (x = 256) is front +Z centerline.
 */
export function createTorsoShadingMap(config: CharacterConfig, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const baseColor = new THREE.Color(config.skinColor);
  const r = Math.round(baseColor.r * 255);
  const g = Math.round(baseColor.g * 255);
  const b = Math.round(baseColor.b * 255);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  const [canvas, ctx] = createCanvas(size);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, size, size);

  const shadowAmt = lum < 0.28 ? 36 : 52;
  const hiAmt = lum < 0.28 ? 44 : 32;
  const shadow = (alpha: number) =>
    `rgba(${Math.max(0, r - shadowAmt)}, ${Math.max(0, g - Math.round(shadowAmt * 0.85))}, ${Math.max(0, b - Math.round(shadowAmt * 0.72))}, ${alpha})`;
  const highlight = (alpha: number) =>
    `rgba(${Math.min(255, r + hiAmt)}, ${Math.min(255, g + Math.round(hiAmt * 0.82))}, ${Math.min(255, b + Math.round(hiAmt * 0.65))}, ${alpha})`;

  // Front ambient warmth + back/side depth wrap (u=0.5 center front, u=0/1 back spine)
  const wrapShade = ctx.createLinearGradient(0, 0, size, 0);
  wrapShade.addColorStop(0, shadow(0.28));
  wrapShade.addColorStop(0.22, shadow(0.1));
  wrapShade.addColorStop(0.5, highlight(0.14));
  wrapShade.addColorStop(0.78, shadow(0.1));
  wrapShade.addColorStop(1, shadow(0.28));
  ctx.fillStyle = wrapShade;
  ctx.fillRect(0, 0, size, size);

  // Clavicles & upper chest shelf
  [-1, 1].forEach((side) => {
    const cx = 256 + side * 56;
    const clav = ctx.createRadialGradient(cx, size * 0.16, 4, cx, size * 0.16, 62);
    clav.addColorStop(0, highlight(0.32));
    clav.addColorStop(0.55, highlight(0.1));
    clav.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = clav;
    ctx.fillRect(cx - 64, size * 0.08, 128, 72);

    // Pectoral volume + sharp lower-pec crease
    const px = 256 + side * 46;
    const py = size * 0.285;
    const pecHi = ctx.createRadialGradient(px, py - 10, 6, px, py, 56);
    pecHi.addColorStop(0, highlight(0.36));
    pecHi.addColorStop(0.65, highlight(0.12));
    pecHi.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pecHi;
    ctx.fillRect(px - 60, py - 60, 120, 110);

    ctx.strokeStyle = shadow(0.38);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(256 + side * 8, size * 0.345);
    ctx.quadraticCurveTo(px, size * 0.385, px + side * 48, size * 0.325);
    ctx.stroke();
  });

  // Central sternum & linea alba vertical furrow
  const sternal = ctx.createLinearGradient(246, 0, 266, 0);
  sternal.addColorStop(0, 'rgba(0,0,0,0)');
  sternal.addColorStop(0.5, shadow(0.34));
  sternal.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sternal;
  ctx.fillRect(246, size * 0.19, 20, size * 0.66);

  // Sculpted 6-pack abdominal pads & tendinous inscriptions
  for (let row = 0; row < 3; row++) {
    const ay = size * (0.47 + row * 0.115);
    [-1, 1].forEach((side) => {
      const ax = 256 + side * 25;
      const ab = ctx.createRadialGradient(ax, ay - 4, 3, ax, ay, 25);
      ab.addColorStop(0, highlight(0.28));
      ab.addColorStop(0.7, 'rgba(0,0,0,0)');
      ab.addColorStop(1, shadow(0.24));
      ctx.fillStyle = ab;
      ctx.fillRect(ax - 26, ay - 26, 52, 52);
    });

    ctx.strokeStyle = shadow(0.24);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(214, ay + 24);
    ctx.lineTo(298, ay + 24);
    ctx.stroke();
  }

  // Serratus anterior & external oblique rib lines
  [-1, 1].forEach((side) => {
    ctx.strokeStyle = shadow(0.22);
    ctx.lineWidth = 3.5;
    for (let s = 0; s < 3; s++) {
      const sx = 256 + side * 78;
      const sy = size * (0.44 + s * 0.085);
      ctx.beginPath();
      ctx.moveTo(sx + side * 22, sy - 14);
      ctx.lineTo(sx - side * 14, sy + 16);
      ctx.stroke();
    }
  });

  // Back spinal furrow & scapular shade near u=0 and u=1
  const spineLeft = ctx.createLinearGradient(0, 0, 22, 0);
  spineLeft.addColorStop(0, shadow(0.36));
  spineLeft.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineLeft;
  ctx.fillRect(0, size * 0.14, 22, size * 0.72);

  const spineRight = ctx.createLinearGradient(size - 22, 0, size, 0);
  spineRight.addColorStop(0, 'rgba(0,0,0,0)');
  spineRight.addColorStop(1, shadow(0.36));
  ctx.fillStyle = spineRight;
  ctx.fillRect(size - 22, size * 0.14, 22, size * 0.72);

  // Fine skin pore noise
  for (let i = 0; i < 900; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const d = Math.random() > 0.5 ? 7 : -7;
    ctx.fillStyle = `rgba(${THREE.MathUtils.clamp(r + d, 0, 255)},${THREE.MathUtils.clamp(g + d, 0, 255)},${THREE.MathUtils.clamp(b + d, 0, 255)},0.2)`;
    ctx.fillRect(px, py, 2, 2);
  }

  return finalizeTexture(canvas, anisotropy, true, 1, 1);
}

/**
 * Projects the fighter's actual studio portrait face onto an unmirrored sculpted cranium UV map
 * (u = 0.5 faces +Z front cleanly), layered over a hand-painted anatomical fallback face.
 */
export function createPortraitFaceTexture(
  config: CharacterConfig,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);

  const base = new THREE.Color(config.skinColor);
  const rBase = Math.round(base.r * 255);
  const gBase = Math.round(base.g * 255);
  const bBase = Math.round(base.b * 255);
  const shadow = base.clone().multiplyScalar(0.74);
  const midShadow = base.clone().multiplyScalar(0.84);
  const warmFlush = base.clone().lerp(new THREE.Color(0xc25b4b), 0.28);
  const hairCol = new THREE.Color(config.hairColor);

  const paintBase = (portraitImg?: HTMLImageElement) => {
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic skin pore micro-texture
    for (let i = 0; i < 550; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.032)' : 'rgba(255,255,255,0.028)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Hairline crown tint (skip for bald Tariq)
    if (config.hairStyle !== 'bald_beard') {
      const scalpGrad = ctx.createLinearGradient(0, 0, 0, 178);
      scalpGrad.addColorStop(0, `#${hairCol.getHexString()}`);
      scalpGrad.addColorStop(0.68, `#${hairCol.getHexString()}`);
      scalpGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scalpGrad;
      ctx.fillRect(0, 0, 512, 178);
    } else {
      // Subtle bald scalp crown specular warmth
      const dome = ctx.createRadialGradient(256, 128, 6, 256, 128, 92);
      dome.addColorStop(0, `rgba(${Math.min(255, rBase + 26)},${Math.min(255, gBase + 22)},${Math.min(255, bBase + 18)},0.34)`);
      dome.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dome;
      ctx.fillRect(150, 40, 212, 176);
    }

    // Lower jaw & sub-chin neck transition
    const neckGrad = ctx.createLinearGradient(0, 396, 0, 512);
    neckGrad.addColorStop(0, 'rgba(0,0,0,0)');
    neckGrad.addColorStop(1, `#${shadow.getHexString()}`);
    ctx.fillStyle = neckGrad;
    ctx.fillRect(0, 396, 512, 116);

    // Painted fallback anatomical face aligned to sculpted cranium landmarks (u: 0.35..0.65 -> x: 179..333)
    // Orbital eye hollows
    [-1, 1].forEach((side) => {
      const ex = 256 + side * 24;
      const ey = 244;
      const socket = ctx.createRadialGradient(ex, ey, 3, ex, ey, 19);
      socket.addColorStop(0, `#${midShadow.getHexString()}`);
      socket.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = socket;
      ctx.fillRect(ex - 20, ey - 20, 40, 36);

      // Almond sclera & iris
      ctx.fillStyle = '#ede8e0';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 8.5, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = config.id === 'western' ? '#3f525c' : '#1b1410';
      ctx.beginPath();
      ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Eyebrow arch
      ctx.strokeStyle = `#${hairCol.getHexString()}`;
      ctx.lineWidth = config.id === 'middle_eastern' ? 5.2 : 4.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - side * 12, ey - 10);
      ctx.quadraticCurveTo(ex, ey - 15, ex + side * 13, ey - 11);
      ctx.stroke();
    });

    // Nasal bridge highlight + nostrils
    const noseBridge = ctx.createLinearGradient(251, 238, 261, 238);
    noseBridge.addColorStop(0, 'rgba(0,0,0,0)');
    noseBridge.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    noseBridge.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = noseBridge;
    ctx.fillRect(250, 236, 12, 48);

    ctx.fillStyle = `#${shadow.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(250, 286, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(262, 286, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lips
    ctx.fillStyle = `#${warmFlush.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(256, 316, 15, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `#${shadow.getHexString()}`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(241, 316);
    ctx.lineTo(271, 316);
    ctx.stroke();

    // Contoured beard texture for Tariq (middle_eastern)
    if (config.hairStyle === 'bald_beard') {
      ctx.fillStyle = `rgba(${Math.round(hairCol.r * 255)},${Math.round(hairCol.g * 255)},${Math.round(hairCol.b * 255)},0.84)`;
      ctx.beginPath();
      ctx.moveTo(196, 286);
      ctx.quadraticCurveTo(212, 344, 256, 368);
      ctx.quadraticCurveTo(300, 344, 316, 286);
      ctx.lineTo(312, 354);
      ctx.quadraticCurveTo(256, 404, 200, 354);
      ctx.closePath();
      ctx.fill();
    }

    if (portraitImg) {
      // Portrait crop mapped tightly onto the sculpted frontal facial oval (u: 0.34..0.66, v: 0.25..0.75)
      const crop =
        config.id === 'middle_eastern'
          ? { sx: 0.436, sy: 0.088, sw: 0.128, sh: 0.148 }
          : config.id === 'asian'
            ? { sx: 0.446, sy: 0.08, sw: 0.108, sh: 0.128 }
            : config.id === 'african'
              ? { sx: 0.445, sy: 0.048, sw: 0.112, sh: 0.132 }
              : { sx: 0.443, sy: 0.075, sw: 0.114, sh: 0.136 };

      const iw = portraitImg.naturalWidth || 1024;
      const ih = portraitImg.naturalHeight || 1024;

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(256, 266, 78, 126, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        portraitImg,
        crop.sx * iw,
        crop.sy * ih,
        crop.sw * iw,
        crop.sh * ih,
        174,
        134,
        164,
        258,
      );
      ctx.restore();

      const feather = ctx.createRadialGradient(256, 266, 56, 256, 266, 114);
      feather.addColorStop(0, 'rgba(0,0,0,0)');
      feather.addColorStop(0.68, 'rgba(0,0,0,0)');
      feather.addColorStop(1, `#${base.getHexString()}`);
      ctx.fillStyle = feather;
      ctx.fillRect(140, 120, 232, 290);
    }

    tex.needsUpdate = true;
  };

  paintBase();

  if (config.portraitUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => paintBase(img);
    img.onerror = () => {};
    img.src = config.portraitUrl;
  }

  return tex;
}

/**
 * Generates photorealistic woven cotton / martial arts gi fabric PBR maps with true normalMap
 * and optional tactical knee reinforcement panels (for Tariq's dark gi pants).
 */
export function createFabricPBRMaps(
  baseHex: number,
  accentHex: number,
  anisotropy: number,
  options?: { withKneePanels?: boolean },
): PBRMapSet {
  const size = 256;
  const baseColor = new THREE.Color(baseHex);
  const accentColor = new THREE.Color(accentHex);

  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `#${baseColor.getHexString()}`;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#cecece';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    aCtx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
    aCtx.fillRect(0, y, size, 2);
    bCtx.fillStyle = y % 8 === 0 ? 'rgba(184,184,184,0.45)' : 'rgba(80,80,80,0.45)';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    aCtx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    aCtx.fillRect(x, 0, 2, size);
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(170,170,170,0.4)' : 'rgba(92,92,92,0.4)';
    bCtx.fillRect(x, 0, 2, size);
  }

  // Subtle fabric tension drape folds in albedo & bump/normal
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * size;
    const grad = aCtx.createLinearGradient(x, 0, x + 24, size);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(
      0.5,
      `rgba(${Math.round(accentColor.r * 255)},${Math.round(accentColor.g * 255)},${Math.round(accentColor.b * 255)},0.16)`,
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, 0, size, size);

    const bg = bCtx.createLinearGradient(x, 0, x + 24, size);
    bg.addColorStop(0, 'rgba(0,0,0,0)');
    bg.addColorStop(0.5, i % 2 === 0 ? 'rgba(210,210,210,0.22)' : 'rgba(55,55,55,0.22)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = bg;
    bCtx.fillRect(0, 0, size, size);
  }

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    bCtx.fillStyle = Math.random() > 0.5 ? 'rgba(192,192,192,0.24)' : 'rgba(68,68,68,0.24)';
    bCtx.fillRect(x, y, 2, 2);
  }

  // Tailored gi side-seam stitching
  aCtx.strokeStyle = 'rgba(0,0,0,0.28)';
  aCtx.setLineDash([4, 3]);
  aCtx.lineWidth = 1.5;
  bCtx.strokeStyle = '#383838';
  bCtx.setLineDash([4, 3]);
  bCtx.lineWidth = 1.5;
  aCtx.beginPath();
  bCtx.beginPath();
  aCtx.moveTo(8, 0);
  aCtx.lineTo(8, size);
  aCtx.moveTo(size - 8, 0);
  aCtx.lineTo(size - 8, size);
  bCtx.moveTo(8, 0);
  bCtx.lineTo(8, size);
  bCtx.moveTo(size - 8, 0);
  bCtx.lineTo(size - 8, size);
  aCtx.stroke();
  bCtx.stroke();

  if (options?.withKneePanels) {
    // Tactical ribbed gi knee reinforcement stitching bands matching Tariq's portrait
    [78, 102, 126].forEach((py) => {
      aCtx.fillStyle = 'rgba(255,255,255,0.045)';
      aCtx.fillRect(21, py, size - 42, 16);
      aCtx.strokeStyle = 'rgba(120,126,136,0.36)';
      aCtx.setLineDash([3, 2]);
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(21, py, size - 42, 16);

      bCtx.fillStyle = 'rgba(176,176,176,0.32)';
      bCtx.fillRect(21, py + 2, size - 42, 12);
      bCtx.strokeStyle = '#404040';
      bCtx.strokeRect(21, py, size - 42, 16);
    });
    aCtx.setLineDash([]);
    bCtx.setLineDash([]);
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 2, 2);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 2, 2);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.8, anisotropy, 2, 2);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 2, 2);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates realistic weathered leather MMA glove maps with pebble grain, scuffs, stitching & normalMap.
 */
export function createLeatherPBRMaps(baseHex: number, anisotropy: number): PBRMapSet {
  const size = 256;
  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `#${baseColor.getHexString()}`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  // Matte-satin cowhide leather roughness (avoids shiny plastic glare)
  rCtx.fillStyle = '#9a9a9a';
  rCtx.fillRect(0, 0, size, size);

  // Subtle multi-tone hide dye variation & edge burnishing
  const dyeGrad = aCtx.createRadialGradient(size * 0.5, size * 0.45, 16, size * 0.5, size * 0.5, size * 0.65);
  dyeGrad.addColorStop(0, `rgba(${Math.min(255, rBase + 14)}, ${Math.min(255, gBase + 12)}, ${Math.min(255, bBase + 10)}, 0.18)`);
  dyeGrad.addColorStop(0.65, 'rgba(0,0,0,0)');
  dyeGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  aCtx.fillStyle = dyeGrad;
  aCtx.fillRect(0, 0, size, size);

  // Dense organic pebbled hide cells (grain + inter-cell pores)
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.8 + Math.random() * 1.6;
    const isRidge = Math.random() > 0.42;
    bCtx.fillStyle = isRidge ? 'rgba(202,202,202,0.44)' : 'rgba(66,66,66,0.44)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();

    if (i % 4 === 0) {
      aCtx.fillStyle = isRidge ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
      aCtx.beginPath();
      aCtx.arc(x, y, r, 0, Math.PI * 2);
      aCtx.fill();
    }
    if (i % 6 === 0) {
      rCtx.fillStyle = isRidge ? 'rgba(138,138,138,0.28)' : 'rgba(196,196,196,0.3)';
      rCtx.beginPath();
      rCtx.arc(x, y, r, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Natural flex creases across the knuckle bend & impact cushion
  for (let c = 0; c < 10; c++) {
    const cy = size * (0.22 + c * 0.055) + (Math.random() - 0.5) * 6;
    aCtx.strokeStyle = 'rgba(0,0,0,0.14)';
    aCtx.lineWidth = 1.0;
    bCtx.strokeStyle = 'rgba(62,62,62,0.42)';
    bCtx.lineWidth = 1.3;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(14, cy);
    bCtx.moveTo(14, cy);
    for (let px = 32; px <= size - 14; px += 28) {
      const jy = cy + (Math.random() - 0.5) * 5;
      aCtx.lineTo(px, jy);
      bCtx.lineTo(px, jy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  // Authentic gym wear scuffs & matte distress marks
  for (let s = 0; s < 22; s++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 8 + Math.random() * 18;
    const dy = (Math.random() - 0.5) * 8;
    aCtx.strokeStyle = 'rgba(220, 204, 180, 0.14)';
    aCtx.lineWidth = 1.0;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + len, y + dy);
    aCtx.stroke();

    bCtx.strokeStyle = 'rgba(68,68,68,0.5)';
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y + dy);
    bCtx.stroke();

    rCtx.strokeStyle = 'rgba(188,188,188,0.45)';
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + len, y + dy);
    rCtx.stroke();
  }

  // Double-needle contoured saddle stitching seams (mimics stitched leather cushion panels)
  const drawSeam = (yPos: number, curveOffset: number) => {
    aCtx.strokeStyle = 'rgba(244, 236, 220, 0.44)';
    aCtx.setLineDash([4, 3]);
    aCtx.lineWidth = 1.4;
    bCtx.strokeStyle = '#d8d8d8';
    bCtx.setLineDash([4, 3]);
    bCtx.lineWidth = 1.6;

    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(8, yPos);
    aCtx.quadraticCurveTo(size * 0.5, yPos + curveOffset, size - 8, yPos);
    bCtx.moveTo(8, yPos);
    bCtx.quadraticCurveTo(size * 0.5, yPos + curveOffset, size - 8, yPos);
    aCtx.stroke();
    bCtx.stroke();
  };
  drawSeam(22, 10);
  drawSeam(size - 22, -10);
  drawSeam(size * 0.52, 12);
  aCtx.setLineDash([]);
  bCtx.setLineDash([]);

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const normalMap = heightCanvasToNormalTexture(bumpC, 2.0, anisotropy, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Crisp embossed leather/brand badge texture for 1st-person MMA glove knuckles & cuff.
 */
export function createGloveCrestTexture(
  bgHex: number,
  accentHex: string,
  label: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 128);
  const c = new THREE.Color(bgHex);
  ctx.fillStyle = `#${c.getHexString()}`;
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 240, 112);

  ctx.fillStyle = '#090b10';
  ctx.fillRect(18, 18, 220, 92);

  ctx.fillStyle = accentHex;
  ctx.font = '800 42px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ARKAN', 128, 52);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(label, 128, 90);

  return finalizeTexture(canvas, anisotropy, true, 1, 1);
}

/**
 * Generates dynamic 3D Arena Sponsored Billboard texture (supports static images & animated GIF/WebP/APNG).
 */
export function createSponsorBillboardTexture(
  ad: SponsoredAd | null,
  slotLabel: string,
  anisotropy: number,
): DynamicCanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);
  let disposed = false;

  const drawBase = (loadedFrame?: CanvasMediaFrame) => {
    if (disposed) return;
    const bg = ctx.createLinearGradient(0, 0, 512, 256);
    if (ad) {
      bg.addColorStop(0, '#0f172a');
      bg.addColorStop(1, '#1e293b');
    } else {
      bg.addColorStop(0, '#11141d');
      bg.addColorStop(1, '#1c2130');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 256);

    if (loadedFrame) {
      ctx.save();
      // Mid-slate backing keeps both dark and white transparent PNG logos legible
      const plateGrad = ctx.createLinearGradient(16, 16, 16, 240);
      plateGrad.addColorStop(0, '#6e7a8c');
      plateGrad.addColorStop(1, '#525e70');
      ctx.fillStyle = plateGrad;
      ctx.fillRect(16, 16, 224, 224);
      ctx.beginPath();
      ctx.rect(16, 16, 224, 224);
      ctx.clip();
      ctx.globalAlpha = 1;
      // Preserve full banner/logo/GIF content without cropping edges
      drawImageContain(ctx, loadedFrame, 20, 20, 216, 216);
      ctx.restore();
    }

    ctx.strokeStyle = ad ? '#f59e0b' : '#475569';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 244);

    if (ad) {
      const textX = loadedFrame ? 256 : 34;
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`OFFICIAL SPONSOR · ${ad.targetPlayerName.toUpperCase()}`, textX, 54);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px "Barlow Condensed", sans-serif';
      ctx.fillText(ad.brandName.toUpperCase().slice(0, 18), textX, 118);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 21px "Plus Jakarta Sans", sans-serif';
      const tag = ad.tagline || 'Championship Arena Partner';
      ctx.fillText(tag.slice(0, 28), textX, 162);

      let host = 'arkan-sponsor';
      try {
        host = new URL(ad.linkUrl).hostname.replace(/^www\./, '');
      } catch {
        host = 'sponsor';
      }
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(textX, 188, 220, 34);
      ctx.fillStyle = '#090b10';
      ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(host.slice(0, 22), textX + 12, 211);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`ARKAN ARENA · ${slotLabel}`, 256, 76);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 54px "Barlow Condensed", sans-serif';
      ctx.fillText('SPONSOR THIS FIGHTER', 256, 144);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Open Sponsors Hub to place your arena ad sign', 256, 194);
    }

    tex.needsUpdate = true;
  };

  drawBase();

  const normalizedAdImage = ad?.imageUrl ? normalizeFlexibleHttpsUrl(ad.imageUrl) : '';
  const mediaHandle =
    normalizedAdImage && isSafeHttpsMediaUrl(normalizedAdImage)
      ? loadCanvasMedia(normalizedAdImage, (frame) => drawBase(frame))
      : null;

  return {
    texture: tex,
    update: (dt: number) => {
      if (!disposed) mediaHandle?.tick(dt);
    },
    dispose: () => {
      disposed = true;
      mediaHandle?.dispose();
      tex.dispose();
    },
  };
}

/**
 * Generates dynamic 3D Arena Entrance/Victory Flag & Portrait Banner texture for a fighter
 * (supports static images & animated GIF/WebP/APNG).
 */
export function createFlagBannerTexture(
  countryCode: string,
  fighterName: string,
  customFlagUrl: string,
  portraitUrl: string,
  anisotropy: number,
): DynamicCanvasTexture {
  const [canvas, ctx] = createCanvas(512, 320);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);
  let disposed = false;

  let loadedFlag: CanvasMediaFrame | undefined;
  let loadedPortrait: CanvasMediaFrame | undefined;

  const drawFlag = () => {
    if (disposed) return;
    const grad = ctx.createLinearGradient(0, 0, 512, 320);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 320);

    if (loadedFlag) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 512, 240);
      ctx.clip();
      drawImageFit(ctx, loadedFlag, 0, 0, 512, 240);
      ctx.restore();
      ctx.fillStyle = 'rgba(8, 10, 16, 0.24)';
      ctx.fillRect(0, 0, 512, 240);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, 512, 20);
    }

    const cardX = 20;
    const cardY = 26;
    const cardW = 166;
    const cardH = 200;
    ctx.fillStyle = '#0b0f19';
    ctx.fillRect(cardX, cardY, cardW, cardH);

    if (loadedPortrait) {
      const iw = loadedPortrait.width || 1024;
      const ih = loadedPortrait.height || 1024;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cardX + 3, cardY + 3, cardW - 6, cardH - 6);
      ctx.clip();
      ctx.drawImage(
        loadedPortrait.source,
        iw * 0.16,
        ih * 0.02,
        iw * 0.68,
        ih * 0.78,
        cardX + 3,
        cardY + 3,
        cardW - 6,
        cardH - 6,
      );
      ctx.restore();
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.font = '900 56px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(countryCode.toUpperCase() || 'AR', cardX + cardW / 2, cardY + 114);
    }

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    ctx.textAlign = 'center';
    const rightCenter = 346;
    if (!loadedFlag) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 104px "Barlow Condensed", sans-serif';
      ctx.fillText(countryCode.toUpperCase() || 'AR', rightCenter, 138);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('ARKAN FIGHTER', rightCenter, 186);
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(216, 72, 260, 108);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(216, 72, 260, 108);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 66px "Barlow Condensed", sans-serif';
      ctx.fillText(countryCode.toUpperCase() || 'AR', rightCenter, 146);
    }

    ctx.fillStyle = 'rgba(8, 10, 16, 0.86)';
    ctx.fillRect(0, 240, 512, 80);

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 312);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 36px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fighterName.toUpperCase().slice(0, 18)} · ${countryCode.toUpperCase()}`, 256, 291);

    tex.needsUpdate = true;
  };

  drawFlag();

  const normalizedFlagUrl = customFlagUrl ? normalizeFlexibleHttpsUrl(customFlagUrl) : '';
  const flagHandle =
    normalizedFlagUrl && isSafeHttpsMediaUrl(normalizedFlagUrl)
      ? loadCanvasMedia(normalizedFlagUrl, (frame) => {
          loadedFlag = frame;
          drawFlag();
        })
      : null;

  const portraitHandle = portraitUrl
    ? loadCanvasMedia(portraitUrl, (frame) => {
        loadedPortrait = frame;
        drawFlag();
      })
    : null;

  return {
    texture: tex,
    update: (dt: number) => {
      if (disposed) return;
      flagHandle?.tick(dt);
      portraitHandle?.tick(dt);
    },
    dispose: () => {
      disposed = true;
      flagHandle?.dispose();
      portraitHandle?.dispose();
      tex.dispose();
    },
  };
}

export function createStreetAsphaltPBR(anisotropy: number): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#252830';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  // Realistic rain-damp puddles
  for (let p = 0; p < 10; p++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 28 + Math.random() * 65;
    const rg = rCtx.createRadialGradient(x, y, 4, x, y, rad);
    rg.addColorStop(0, 'rgba(22, 22, 22, 0.94)');
    rg.addColorStop(0.6, 'rgba(56, 56, 56, 0.62)');
    rg.addColorStop(1, 'rgba(216, 216, 216, 0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    const ag = aCtx.createRadialGradient(x, y, 4, x, y, rad);
    ag.addColorStop(0, 'rgba(8, 10, 14, 0.42)');
    ag.addColorStop(1, 'rgba(0, 0, 0, 0)');
    aCtx.fillStyle = ag;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 24 + Math.floor(Math.random() * 44);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    aCtx.fillRect(x, y, 2, 2);

    const bv = 68 + Math.floor(Math.random() * 118);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  for (let c = 0; c < 8; c++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    aCtx.strokeStyle = 'rgba(10, 11, 14, 0.88)';
    aCtx.lineWidth = 2;
    bCtx.strokeStyle = 'rgba(20, 20, 20, 0.94)';
    bCtx.lineWidth = 2.5;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    for (let s = 0; s < 10; s++) {
      x += (Math.random() - 0.5) * 38;
      y += (Math.random() - 0.5) * 38;
      aCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  aCtx.strokeStyle = 'rgba(245, 158, 11, 0.62)';
  aCtx.lineWidth = 5;
  aCtx.strokeRect(24, 24, size - 48, size - 48);
  aCtx.beginPath();
  aCtx.arc(size / 2, size / 2, 65, 0, Math.PI * 2);
  aCtx.stroke();

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.9, anisotropy, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createRingCanvasPBR(anisotropy: number): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#ddd8cc';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    aCtx.fillStyle = 'rgba(0,0,0,0.03)';
    aCtx.fillRect(0, y, size, 1);
    bCtx.fillStyle = y % 8 === 0 ? 'rgba(174,174,174,0.38)' : 'rgba(90,90,90,0.38)';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    aCtx.fillStyle = 'rgba(0,0,0,0.03)';
    aCtx.fillRect(x, 0, 1, size);
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(168,168,168,0.34)' : 'rgba(98,98,98,0.34)';
    bCtx.fillRect(x, 0, 2, size);
  }

  for (let i = 0; i < 65; i++) {
    const x = size * 0.18 + Math.random() * size * 0.64;
    const y = size * 0.18 + Math.random() * size * 0.64;
    const rad = 8 + Math.random() * 22;
    const g = aCtx.createRadialGradient(x, y, 1, x, y, rad);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(85,78,66,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  aCtx.strokeStyle = '#991b1b';
  aCtx.lineWidth = 17;
  aCtx.strokeRect(16, 16, size - 32, size - 32);

  aCtx.strokeStyle = '#1f2937';
  aCtx.lineWidth = 3.5;
  aCtx.strokeRect(42, 42, size - 84, size - 84);

  aCtx.beginPath();
  aCtx.arc(size / 2, size / 2, 92, 0, Math.PI * 2);
  aCtx.fillStyle = 'rgba(16, 20, 28, 0.94)';
  aCtx.fill();
  aCtx.lineWidth = 5;
  aCtx.strokeStyle = '#f59e0b';
  aCtx.stroke();

  rCtx.beginPath();
  rCtx.arc(size / 2, size / 2, 92, 0, Math.PI * 2);
  rCtx.fillStyle = '#686868';
  rCtx.fill();

  aCtx.fillStyle = '#f8fafc';
  aCtx.font = '800 54px "Barlow Condensed", sans-serif';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillText('ARKAN', size / 2, size / 2 + 2);

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.55, anisotropy, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createMallTerrazzoPBR(anisotropy: number): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#eae6de';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#949494';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#404040';
  rCtx.fillRect(0, 0, size, size);

  aCtx.strokeStyle = 'rgba(148, 142, 132, 0.24)';
  aCtx.lineWidth = 1.4;
  for (let v = 0; v < 12; v++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (Math.random() - 0.5) * 38;
      y += (Math.random() - 0.5) * 38;
      aCtx.lineTo(x, y);
    }
    aCtx.stroke();
  }

  const flecks = ['#c8c0b4', '#a89f91', '#d6c7a9', '#8a9199', '#f7f5f0'];
  for (let i = 0; i < 850; i++) {
    aCtx.fillStyle = flecks[i % flecks.length];
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 1.8;
    aCtx.fillRect(x, y, r, r);
  }

  const step = 64;
  aCtx.strokeStyle = 'rgba(110, 108, 102, 0.45)';
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = '#242424';
  bCtx.lineWidth = 2.5;
  rCtx.strokeStyle = '#e5e5e5';
  rCtx.lineWidth = 2.5;
  for (let i = 0; i <= size; i += step) {
    aCtx.beginPath();
    aCtx.moveTo(i, 0);
    aCtx.lineTo(i, size);
    aCtx.moveTo(0, i);
    aCtx.lineTo(size, i);
    aCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i, size);
    bCtx.moveTo(0, i);
    bCtx.lineTo(size, i);
    bCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(i, 0);
    rCtx.lineTo(i, size);
    rCtx.moveTo(0, i);
    rCtx.lineTo(size, i);
    rCtx.stroke();
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 5, 5);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 5, 5);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.5, anisotropy, 5, 5);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 5, 5);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createBeachSandPBR(anisotropy: number): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#e0c088';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e8e8e8';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 6) {
    aCtx.strokeStyle = y % 12 === 0 ? 'rgba(255,244,210,0.34)' : 'rgba(165,126,66,0.22)';
    aCtx.lineWidth = 2.5;
    bCtx.strokeStyle = y % 12 === 0 ? 'rgba(218,218,218,0.58)' : 'rgba(56,56,56,0.58)';
    bCtx.lineWidth = 2.5;
    aCtx.beginPath();
    bCtx.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const wave = Math.sin(x * 0.05 + y * 0.07) * 3.5;
      if (x === 0) {
        aCtx.moveTo(x, y + wave);
        bCtx.moveTo(x, y + wave);
      } else {
        aCtx.lineTo(x, y + wave);
        bCtx.lineTo(x, y + wave);
      }
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    aCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,248,225,0.32)' : 'rgba(145,108,58,0.26)';
    aCtx.fillRect(x, y, 2, 2);
    if (i % 10 === 0) {
      rCtx.fillStyle = '#383838';
      rCtx.fillRect(x, y, 1.5, 1.5);
    }
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 7, 7);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 7, 7);
  const normalMap = heightCanvasToNormalTexture(bumpC, 1.9, anisotropy, 7, 7);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 7, 7);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createBrickPBR(anisotropy: number): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#3b2c27';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#282828';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e5e5e5';
  rCtx.fillRect(0, 0, size, size);

  const brickH = 24;
  const brickW = 54;
  for (let row = 0; row < 12; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < 6; col++) {
      const shade = 72 + Math.floor(Math.random() * 40);
      aCtx.fillStyle = `rgb(${shade + 26}, ${shade - 10}, ${shade - 16})`;
      aCtx.fillRect(col * brickW + offset + 3, row * brickH + 3, brickW - 6, brickH - 6);

      bCtx.fillStyle = `rgb(${168 + Math.floor(Math.random() * 42)},180,180)`;
      bCtx.fillRect(col * brickW + offset + 3, row * brickH + 3, brickW - 6, brickH - 6);
    }
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 3, 3);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 3, 3);
  const normalMap = heightCanvasToNormalTexture(bumpC, 2.5, anisotropy, 3, 3);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 3, 3);
  return {
    map,
    bumpMap,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
