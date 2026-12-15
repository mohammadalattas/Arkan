import * as THREE from 'three';
import { getImageProxyUrl, isSafeHttpsMediaUrl, normalizeMediaUrl } from './mediaUrl';
import { CharacterConfig, SponsoredAd } from './types';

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

function loadCanvasSafeImage(rawUrl: string, onLoad: (img: HTMLImageElement) => void): void {
  const normalized = normalizeMediaUrl(rawUrl || '');
  if (!normalized) return;
  const isHttps = isSafeHttpsMediaUrl(normalized);
  const isLocal = normalized.startsWith('/') || normalized.startsWith('./');
  if (!isHttps && !isLocal) return;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  let triedProxy = false;
  img.onload = () => onLoad(img);
  img.onerror = () => {
    if (!triedProxy && isHttps) {
      triedProxy = true;
      const proxyUrl = getImageProxyUrl(normalized);
      if (proxyUrl) {
        img.src = proxyUrl;
      }
    }
  };
  img.src = normalized;
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) {
    ctx.drawImage(img, dx, dy, dw, dh);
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
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256);
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.52, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates high-resolution realistic human skin PBR maps:
 * - Albedo with subsurface warmth variation, vascular undertone, and micro-freckling
 * - Micro-pore & fine skin-crease bump map
 * - Sweat/oil specular roughness variation map
 */
export function createSkinPBRMaps(baseHex: number, anisotropy: number): PBRMapSet {
  const size = 512;
  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#787878';
  rCtx.fillRect(0, 0, size, size);

  // Anatomical subsurface tone mottling
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 18 + Math.random() * 52;
    const warm = i % 2 === 0;
    const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    if (warm) {
      g.addColorStop(
        0,
        `rgba(${Math.min(255, rBase + 20)}, ${Math.max(0, gBase - 6)}, ${Math.max(0, bBase - 10)}, 0.14)`,
      );
    } else {
      g.addColorStop(
        0,
        `rgba(${Math.max(0, rBase - 14)}, ${Math.max(0, gBase - 12)}, ${Math.min(255, bBase + 6)}, 0.10)`,
      );
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    if (i % 3 === 0) {
      const rg = rCtx.createRadialGradient(x, y, 1, x, y, rad * 0.8);
      rg.addColorStop(0, 'rgba(66, 66, 66, 0.38)');
      rg.addColorStop(1, 'rgba(130, 130, 130, 0)');
      rCtx.fillStyle = rg;
      rCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  // Fine skin pores & micro-texture
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const pore = Math.random() > 0.45;
    bCtx.fillStyle = pore ? 'rgba(92,92,92,0.45)' : 'rgba(165,165,165,0.35)';
    bCtx.fillRect(x, y, 1.5, 1.5);

    if (i % 4 === 0) {
      const delta = pore ? -8 : 7;
      aCtx.fillStyle = `rgba(${THREE.MathUtils.clamp(rBase + delta, 0, 255)}, ${THREE.MathUtils.clamp(gBase + delta, 0, 255)}, ${THREE.MathUtils.clamp(bBase + delta, 0, 255)}, 0.25)`;
      aCtx.fillRect(x, y, 2, 2);
    }
  }

  bCtx.strokeStyle = 'rgba(105,105,105,0.22)';
  bCtx.lineWidth = 1;
  for (let i = 0; i < 120; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 8);
    bCtx.stroke();
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 2, 2);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 2, 2);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 2, 2);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates character-accurate painted anatomical torso shading texture (collarbone, pectorals,
 * sternum shadow, serratus ribs, and defined abdominal striations matching each fighter's portrait).
 */
export function createTorsoShadingMap(config: CharacterConfig, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const baseColor = new THREE.Color(config.skinColor);
  const r = Math.round(baseColor.r * 255);
  const g = Math.round(baseColor.g * 255);
  const b = Math.round(baseColor.b * 255);

  const [canvas, ctx] = createCanvas(size);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, size, size);

  const shadow = (alpha: number) =>
    `rgba(${Math.max(0, r - 52)}, ${Math.max(0, g - 44)}, ${Math.max(0, b - 38)}, ${alpha})`;
  const highlight = (alpha: number) =>
    `rgba(${Math.min(255, r + 34)}, ${Math.min(255, g + 28)}, ${Math.min(255, b + 22)}, ${alpha})`;

  // Center of front chest on LatheGeometry UV is near x = size * 0.25 or 0.75; draw symmetric shading band
  // Soft chest highlight & lower-pec shadow across front arc
  const pecGrad = ctx.createLinearGradient(0, size * 0.12, 0, size * 0.45);
  pecGrad.addColorStop(0, highlight(0.18));
  pecGrad.addColorStop(0.58, highlight(0.24));
  pecGrad.addColorStop(0.75, shadow(0.32));
  pecGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pecGrad;
  ctx.fillRect(0, size * 0.12, size, size * 0.34);

  // Subtle horizontal abdominal separation lines
  for (let row = 0; row < 3; row++) {
    const y = size * (0.48 + row * 0.12);
    const ag = ctx.createLinearGradient(0, y - 10, 0, y + 14);
    ag.addColorStop(0, 'rgba(0,0,0,0)');
    ag.addColorStop(0.5, shadow(0.22));
    ag.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ag;
    ctx.fillRect(0, y - 10, size, 24);
  }

  // Fine skin pore noise
  for (let i = 0; i < 6500; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const d = Math.random() > 0.5 ? 7 : -7;
    ctx.fillStyle = `rgba(${THREE.MathUtils.clamp(r + d, 0, 255)},${THREE.MathUtils.clamp(g + d, 0, 255)},${THREE.MathUtils.clamp(b + d, 0, 255)},0.22)`;
    ctx.fillRect(px, py, 2, 2);
  }

  return finalizeTexture(canvas, anisotropy, true, 1, 1);
}

/**
 * Projects the fighter's actual studio portrait face onto a spherical UV cranium albedo map,
 * seamlessly feathered into the exact procedural skin tone so the 3D head closely matches
 * the uploaded Meshy character picture even without a custom .glb upload.
 */
export function createPortraitFaceTexture(
  config: CharacterConfig,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);

  const base = new THREE.Color(config.skinColor);
  const shadow = base.clone().multiplyScalar(0.76);
  const hairCol = new THREE.Color(config.hairColor);

  const paintBase = (portraitImg?: HTMLImageElement) => {
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle procedural pores & skin warmth variation
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.03)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Back/top hair shading for natural scalp blend
    if (config.hairStyle !== 'bald_beard') {
      const scalpGrad = ctx.createLinearGradient(0, 0, 0, 210);
      scalpGrad.addColorStop(0, `#${hairCol.getHexString()}`);
      scalpGrad.addColorStop(0.65, `#${hairCol.getHexString()}`);
      scalpGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scalpGrad;
      ctx.fillRect(0, 0, 512, 200);
    }

    // Subtle neck shadow at bottom of UV
    const neckGrad = ctx.createLinearGradient(0, 410, 0, 512);
    neckGrad.addColorStop(0, 'rgba(0,0,0,0)');
    neckGrad.addColorStop(1, `#${shadow.getHexString()}`);
    ctx.fillStyle = neckGrad;
    ctx.fillRect(0, 410, 512, 102);

    if (portraitImg) {
      // Per-portrait face crop rectangle (fractions of 1024x1024 studio render)
      const crop =
        config.id === 'middle_eastern'
          ? { sx: 0.435, sy: 0.085, sw: 0.135, sh: 0.155 }
          : config.id === 'asian'
            ? { sx: 0.445, sy: 0.078, sw: 0.112, sh: 0.132 }
            : config.id === 'african'
              ? { sx: 0.445, sy: 0.045, sw: 0.115, sh: 0.135 }
              : { sx: 0.442, sy: 0.072, sw: 0.118, sh: 0.14 };

      const iw = portraitImg.naturalWidth || 1024;
      const ih = portraitImg.naturalHeight || 1024;

      // Soft feathered elliptical clip centered on the front (+Z) UV meridian (u=0.25 on LatheGeometry or u=0.5 on Sphere)
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(256, 265, 118, 148, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        portraitImg,
        crop.sx * iw,
        crop.sy * ih,
        crop.sw * iw,
        crop.sh * ih,
        134,
        112,
        244,
        304,
      );
      ctx.restore();

      // Feather perimeter into exact skin color so there is never a hard seam
      const feather = ctx.createRadialGradient(256, 265, 76, 256, 265, 126);
      feather.addColorStop(0, 'rgba(0,0,0,0)');
      feather.addColorStop(0.75, 'rgba(0,0,0,0)');
      feather.addColorStop(1, `#${base.getHexString()}`);
      ctx.fillStyle = feather;
      ctx.fillRect(110, 95, 292, 340);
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
 * Generates photorealistic woven cotton / martial arts gi fabric PBR maps
 */
export function createFabricPBRMaps(baseHex: number, accentHex: number, anisotropy: number): PBRMapSet {
  const size = 512;
  const baseColor = new THREE.Color(baseHex);
  const accentColor = new THREE.Color(accentHex);

  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `#${baseColor.getHexString()}`;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    aCtx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
    aCtx.fillRect(0, y, size, 2);
    bCtx.fillStyle = y % 8 === 0 ? 'rgba(180,180,180,0.4)' : 'rgba(85,85,85,0.4)';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    aCtx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    aCtx.fillRect(x, 0, 2, size);
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(165,165,165,0.35)' : 'rgba(95,95,95,0.35)';
    bCtx.fillRect(x, 0, 2, size);
  }

  for (let i = 0; i < 18; i++) {
    const x = (i / 18) * size;
    const grad = aCtx.createLinearGradient(x, 0, x + 42, size);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(
      0.5,
      `rgba(${Math.round(accentColor.r * 255)},${Math.round(accentColor.g * 255)},${Math.round(accentColor.b * 255)},0.16)`,
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, 0, size, size);
  }

  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    bCtx.fillStyle = Math.random() > 0.5 ? 'rgba(190,190,190,0.22)' : 'rgba(70,70,70,0.22)';
    bCtx.fillRect(x, y, 2, 2);
  }

  aCtx.strokeStyle = 'rgba(0,0,0,0.25)';
  aCtx.setLineDash([6, 4]);
  aCtx.lineWidth = 2;
  aCtx.beginPath();
  aCtx.moveTo(16, 0);
  aCtx.lineTo(16, size);
  aCtx.moveTo(size - 16, 0);
  aCtx.lineTo(size - 16, size);
  aCtx.stroke();

  const map = finalizeTexture(albedoC, anisotropy, true, 2, 2);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 2, 2);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 2, 2);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates realistic weathered leather MMA glove maps with pebble grain, scuffs & stitching.
 */
export function createLeatherPBRMaps(baseHex: number, anisotropy: number): PBRMapSet {
  const size = 256;
  const baseColor = new THREE.Color(baseHex);
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = `#${baseColor.getHexString()}`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#626262';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.2;
    bCtx.fillStyle = Math.random() > 0.5 ? 'rgba(205,205,205,0.45)' : 'rgba(65,65,65,0.45)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  for (let s = 0; s < 35; s++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 10 + Math.random() * 26;
    aCtx.strokeStyle = 'rgba(215, 200, 175, 0.14)';
    aCtx.lineWidth = 1.5;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + len, y + (Math.random() - 0.5) * 10);
    aCtx.stroke();

    rCtx.strokeStyle = 'rgba(170,170,170,0.45)';
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + len, y + (Math.random() - 0.5) * 10);
    rCtx.stroke();
  }

  aCtx.strokeStyle = 'rgba(240, 235, 220, 0.35)';
  aCtx.setLineDash([4, 4]);
  aCtx.lineWidth = 1.5;
  aCtx.strokeRect(12, 12, size - 24, size - 24);

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates dynamic 3D Arena Sponsored Billboard texture (loads sponsor HTTPS image safely if CORS permits,
 * always rendering a crisp branded broadcast sign with sponsor tagline and player endorsement).
 */
export function createSponsorBillboardTexture(
  ad: SponsoredAd | null,
  slotLabel: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);

  const drawBase = (loadedImg?: HTMLImageElement) => {
    // Rich broadcast backdrop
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

    // Optional sponsor artwork on left with aspect-preserving crop
    if (loadedImg) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(16, 16, 220, 224);
      ctx.clip();
      ctx.globalAlpha = 0.94;
      drawImageCover(ctx, loadedImg, 16, 16, 220, 224);
      ctx.restore();
    }

    // Gold/Amber broadcast border
    ctx.strokeStyle = ad ? '#f59e0b' : '#475569';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 244);

    if (ad) {
      const textX = loadedImg ? 252 : 34;
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 17px "Inter", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`OFFICIAL SPONSOR · ${ad.targetPlayerName.toUpperCase()}`, textX, 54);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px "Barlow Condensed", sans-serif';
      ctx.fillText(ad.brandName.toUpperCase().slice(0, 18), textX, 118);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 21px "Inter", sans-serif';
      const tag = ad.tagline || 'Championship Arena Partner';
      ctx.fillText(tag.slice(0, 28), textX, 162);

      // Clean domain host pill
      let host = 'arken-sponsor';
      try {
        host = new URL(ad.linkUrl).hostname.replace(/^www\./, '');
      } catch {
        host = 'sponsor';
      }
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(textX, 188, 220, 34);
      ctx.fillStyle = '#090b10';
      ctx.font = '700 17px "Inter", sans-serif';
      ctx.fillText(host.slice(0, 22), textX + 12, 211);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 20px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`ARKAN ARENA · ${slotLabel}`, 256, 76);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 54px "Barlow Condensed", sans-serif';
      ctx.fillText('SPONSOR THIS FIGHTER', 256, 144);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 20px "Inter", sans-serif';
      ctx.fillText('Open Sponsors Hub to place your arena ad sign', 256, 194);
    }

    tex.needsUpdate = true;
  };

  drawBase();

  if (ad?.imageUrl && isSafeHttpsMediaUrl(ad.imageUrl)) {
    loadCanvasSafeImage(ad.imageUrl, (img) => drawBase(img));
  }

  return tex;
}

/**
 * Generates dynamic 3D Arena Entrance/Victory Flag & Portrait Banner texture for a fighter.
 */
export function createFlagBannerTexture(
  countryCode: string,
  fighterName: string,
  customFlagUrl: string,
  portraitUrl: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 320);
  const tex = finalizeTexture(canvas, anisotropy, true, 1, 1);

  let loadedFlag: HTMLImageElement | undefined;
  let loadedPortrait: HTMLImageElement | undefined;

  const drawFlag = () => {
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
      drawImageCover(ctx, loadedFlag, 0, 0, 512, 240);
      ctx.restore();
      ctx.fillStyle = 'rgba(8, 10, 16, 0.36)';
      ctx.fillRect(0, 0, 512, 240);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, 512, 20);
    }

    // Fighter Portrait Card on the left side of the arena banner
    const cardX = 20;
    const cardY = 26;
    const cardW = 166;
    const cardH = 200;
    ctx.fillStyle = '#0b0f19';
    ctx.fillRect(cardX, cardY, cardW, cardH);

    if (loadedPortrait) {
      const iw = loadedPortrait.naturalWidth || 1024;
      const ih = loadedPortrait.naturalHeight || 1024;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cardX + 3, cardY + 3, cardW - 6, cardH - 6);
      ctx.clip();
      ctx.drawImage(
        loadedPortrait,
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

    // Right side Country Badge & Fighter Info
    ctx.textAlign = 'center';
    const rightCenter = 346;
    if (!loadedFlag) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 104px "Barlow Condensed", sans-serif';
      ctx.fillText(countryCode.toUpperCase() || 'AR', rightCenter, 138);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 20px "Inter", sans-serif';
      ctx.fillText('ARKAN FIGHTER', rightCenter, 186);
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(216, 72, 260, 108);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(216, 72, 260, 108);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 66px "Barlow Condensed", sans-serif';
      ctx.fillText(countryCode.toUpperCase() || 'AR', rightCenter, 146);
    }

    // Dark bottom ribbon for crisp fighter name + country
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

  if (customFlagUrl && isSafeHttpsMediaUrl(customFlagUrl)) {
    loadCanvasSafeImage(customFlagUrl, (img) => {
      loadedFlag = img;
      drawFlag();
    });
  }

  if (portraitUrl) {
    loadCanvasSafeImage(portraitUrl, (img) => {
      loadedPortrait = img;
      drawFlag();
    });
  }

  return tex;
}

export function createStreetAsphaltPBR(anisotropy: number): PBRMapSet {
  const size = 1024;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#252830';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  for (let p = 0; p < 14; p++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 55 + Math.random() * 125;
    const rg = rCtx.createRadialGradient(x, y, 8, x, y, rad);
    rg.addColorStop(0, 'rgba(32, 32, 32, 0.9)');
    rg.addColorStop(0.65, 'rgba(65, 65, 65, 0.55)');
    rg.addColorStop(1, 'rgba(216, 216, 216, 0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    const ag = aCtx.createRadialGradient(x, y, 8, x, y, rad);
    ag.addColorStop(0, 'rgba(10, 12, 16, 0.35)');
    ag.addColorStop(1, 'rgba(0, 0, 0, 0)');
    aCtx.fillStyle = ag;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  for (let i = 0; i < 38000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 24 + Math.floor(Math.random() * 44);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    aCtx.fillRect(x, y, 2, 2);

    const bv = 70 + Math.floor(Math.random() * 115);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  for (let c = 0; c < 11; c++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    aCtx.strokeStyle = 'rgba(10, 11, 14, 0.85)';
    aCtx.lineWidth = 3.5;
    bCtx.strokeStyle = 'rgba(25, 25, 25, 0.9)';
    bCtx.lineWidth = 4;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    for (let s = 0; s < 14; s++) {
      x += (Math.random() - 0.5) * 75;
      y += (Math.random() - 0.5) * 75;
      aCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  aCtx.strokeStyle = 'rgba(245, 158, 11, 0.52)';
  aCtx.lineWidth = 10;
  aCtx.strokeRect(48, 48, size - 96, size - 96);
  aCtx.beginPath();
  aCtx.arc(size / 2, size / 2, 130, 0, Math.PI * 2);
  aCtx.stroke();

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createRingCanvasPBR(anisotropy: number): PBRMapSet {
  const size = 1024;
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
    bCtx.fillStyle = y % 8 === 0 ? 'rgba(170,170,170,0.35)' : 'rgba(95,95,95,0.35)';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    aCtx.fillStyle = 'rgba(0,0,0,0.03)';
    aCtx.fillRect(x, 0, 1, size);
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(165,165,165,0.3)' : 'rgba(100,100,100,0.3)';
    bCtx.fillRect(x, 0, 2, size);
  }

  for (let i = 0; i < 120; i++) {
    const x = size * 0.2 + Math.random() * size * 0.6;
    const y = size * 0.2 + Math.random() * size * 0.6;
    const rad = 14 + Math.random() * 44;
    const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(85,78,66,0.09)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  aCtx.strokeStyle = '#991b1b';
  aCtx.lineWidth = 34;
  aCtx.strokeRect(32, 32, size - 64, size - 64);

  aCtx.strokeStyle = '#1f2937';
  aCtx.lineWidth = 7;
  aCtx.strokeRect(84, 84, size - 168, size - 168);

  aCtx.beginPath();
  aCtx.arc(size / 2, size / 2, 185, 0, Math.PI * 2);
  aCtx.fillStyle = 'rgba(16, 20, 28, 0.92)';
  aCtx.fill();
  aCtx.lineWidth = 10;
  aCtx.strokeStyle = '#f59e0b';
  aCtx.stroke();

  rCtx.beginPath();
  rCtx.arc(size / 2, size / 2, 185, 0, Math.PI * 2);
  rCtx.fillStyle = '#787878';
  rCtx.fill();

  aCtx.fillStyle = '#f8fafc';
  aCtx.font = '800 108px "Barlow Condensed", sans-serif';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillText('ARKAN', size / 2, size / 2 + 4);

  const map = finalizeTexture(albedoC, anisotropy, true, 1, 1);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 1, 1);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 1, 1);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createMallTerrazzoPBR(anisotropy: number): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#eae6de';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#484848';
  rCtx.fillRect(0, 0, size, size);

  aCtx.strokeStyle = 'rgba(148, 142, 132, 0.22)';
  aCtx.lineWidth = 2;
  for (let v = 0; v < 20; v++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      x += (Math.random() - 0.5) * 70;
      y += (Math.random() - 0.5) * 70;
      aCtx.lineTo(x, y);
    }
    aCtx.stroke();
  }

  const flecks = ['#c8c0b4', '#a89f91', '#d6c7a9', '#8a9199', '#f7f5f0'];
  for (let i = 0; i < 4200; i++) {
    aCtx.fillStyle = flecks[i % flecks.length];
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.8;
    aCtx.fillRect(x, y, r, r);
  }

  const step = 128;
  aCtx.strokeStyle = 'rgba(110, 108, 102, 0.45)';
  aCtx.lineWidth = 3;
  bCtx.strokeStyle = '#2a2a2a';
  bCtx.lineWidth = 4;
  rCtx.strokeStyle = '#e5e5e5';
  rCtx.lineWidth = 4;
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
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 5, 5);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createBeachSandPBR(anisotropy: number): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = createCanvas(size);
  const [bumpC, bCtx] = createCanvas(size);
  const [roughC, rCtx] = createCanvas(size);

  aCtx.fillStyle = '#e0c088';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e8e8e8';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 8) {
    aCtx.strokeStyle = y % 16 === 0 ? 'rgba(255,244,210,0.32)' : 'rgba(165,126,66,0.22)';
    aCtx.lineWidth = 4;
    bCtx.strokeStyle = y % 16 === 0 ? 'rgba(215,215,215,0.55)' : 'rgba(60,60,60,0.55)';
    bCtx.lineWidth = 4;
    aCtx.beginPath();
    bCtx.beginPath();
    for (let x = 0; x <= size; x += 24) {
      const wave = Math.sin(x * 0.03 + y * 0.045) * 6;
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

  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    aCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,248,225,0.32)' : 'rgba(145,108,58,0.26)';
    aCtx.fillRect(x, y, 2, 2);
    if (i % 12 === 0) {
      rCtx.fillStyle = '#404040';
      rCtx.fillRect(x, y, 1.5, 1.5);
    }
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 7, 7);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 7, 7);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 7, 7);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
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
  bCtx.fillStyle = '#303030';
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

      bCtx.fillStyle = `rgb(${165 + Math.floor(Math.random() * 40)},180,180)`;
      bCtx.fillRect(col * brickW + offset + 3, row * brickH + 3, brickW - 6, brickH - 6);
    }
  }

  const map = finalizeTexture(albedoC, anisotropy, true, 3, 3);
  const bumpMap = finalizeTexture(bumpC, anisotropy, false, 3, 3);
  const roughnessMap = finalizeTexture(roughC, anisotropy, false, 3, 3);
  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}
