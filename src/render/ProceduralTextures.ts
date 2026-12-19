import * as THREE from 'three';

const armorTextureCache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function finalizeTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createHeroArmorTexture(
  baseHex: string,
  trimHex: string,
  style: 'PLATE' | 'ROBE' | 'LEATHER' = 'PLATE'
): THREE.CanvasTexture | null {
  const key = `${baseHex}|${trimHex}|${style}`;
  const cached = armorTextureCache.get(key);
  if (cached) return cached;

  const pair = makeCanvas(128);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  // Base gradient shading for fake micro-bevel depth
  const grad = ctx.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, baseHex);
  grad.addColorStop(0.55, baseHex);
  grad.addColorStop(1, '#111827');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  if (style === 'PLATE') {
    // Layered armor seams + rivets + filigree crest
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, 116, 116);
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.lineTo(128, 64);
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 128);
    ctx.stroke();

    ctx.strokeStyle = trimHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 108, 108);

    // Center diamond emblem
    ctx.fillStyle = trimHex;
    ctx.beginPath();
    ctx.moveTo(64, 34);
    ctx.lineTo(82, 64);
    ctx.lineTo(64, 94);
    ctx.lineTo(46, 64);
    ctx.closePath();
    ctx.fill();

    // Specular metallic sheen stripe
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, 18, 128, 10);
  } else if (style === 'ROBE') {
    // Fabric vertical folds + arcane gold hem + rune glyphs
    for (let x = 8; x < 128; x += 16) {
      ctx.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(x, 0, 6, 128);
    }
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, 0, 128, 12);
    ctx.fillRect(0, 116, 128, 12);
    ctx.strokeStyle = trimHex;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(64, 64, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(64, 64, 13, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Leather diagonal stitching + buckled straps
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 2;
    for (let i = -128; i < 256; i += 20) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, 54, 128, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fillRect(52, 50, 24, 24);
  }

  const tex = finalizeTexture(canvas, 1, 1);
  armorTextureCache.set(key, tex);
  return tex;
}

export function createMeadowTexture(): THREE.CanvasTexture {
  const pair = makeCanvas(512);
  if (!pair) return new THREE.CanvasTexture(document.createElement('canvas'));
  const [canvas, ctx] = pair;

  // Warm lush canyon grass base
  ctx.fillStyle = '#2d5b3c';
  ctx.fillRect(0, 0, 512, 512);

  // Layered sunlit moss & shade patches
  for (let i = 0; i < 210; i++) {
    const x = (Math.sin(i * 12.9898) * 0.5 + 0.5) * 512;
    const y = (Math.cos(i * 78.233) * 0.5 + 0.5) * 512;
    const r = 16 + (i % 38);
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(66, 126, 78, 0.34)'
        : i % 4 === 1
          ? 'rgba(28, 62, 42, 0.42)'
          : i % 4 === 2
            ? 'rgba(92, 146, 86, 0.24)'
            : 'rgba(54, 96, 62, 0.28)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized grass tufts, pebbles, and rare golden wildflowers
  for (let i = 0; i < 820; i++) {
    const x = (Math.abs(Math.sin(i * 45.123)) * 512) % 512;
    const y = (Math.abs(Math.cos(i * 91.771)) * 512) % 512;
    if (i % 29 === 0) {
      ctx.fillStyle = 'rgba(245, 222, 134, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (i % 19 === 0) {
      ctx.fillStyle = 'rgba(130, 142, 132, 0.35)';
      ctx.fillRect(x, y, 4, 3);
    } else {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(96, 166, 102, 0.38)' : 'rgba(26, 66, 40, 0.36)';
      ctx.fillRect(x, y, 2, 7);
    }
  }

  return finalizeTexture(canvas, 18, 18);
}

export function createLaneFlagstoneTexture(): THREE.CanvasTexture {
  const pair = makeCanvas(512);
  if (!pair) return new THREE.CanvasTexture(document.createElement('canvas'));
  const [canvas, ctx] = pair;

  ctx.fillStyle = '#5c5852';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 4;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset;
      const y = r * cellH;
      const shade = ((r * 7 + c * 13) % 18) - 9;
      ctx.fillStyle = `rgb(${128 + shade}, ${120 + shade}, ${106 + shade})`;
      ctx.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);

      // Top-left stone bevel highlight
      ctx.fillStyle = 'rgba(255, 246, 224, 0.14)';
      ctx.fillRect(x + 4, y + 4, cellW - 8, 5);

      ctx.strokeStyle = 'rgba(222, 196, 134, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 5, y + 5, cellW - 10, cellH - 10);
    }
  }

  // Carved royal lane center inlay strip
  ctx.fillStyle = 'rgba(218, 178, 86, 0.22)';
  ctx.fillRect(244, 0, 24, 512);
  ctx.strokeStyle = 'rgba(244, 210, 120, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(244, 0, 24, 512);

  return finalizeTexture(canvas, 1, 14);
}

export function createSanctuaryMedallionTexture(isOrder: boolean): THREE.CanvasTexture {
  const pair = makeCanvas(512);
  if (!pair) return new THREE.CanvasTexture(document.createElement('canvas'));
  const [canvas, ctx] = pair;

  const base = isOrder ? '#2c3d57' : '#4a2b30';
  const rim = isOrder ? '#38bdf8' : '#f87171';
  const gold = '#e5b84b';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  // Radial stonework rings
  const cx = 256;
  const cy = 256;
  for (let rad = 240; rad >= 60; rad -= 42) {
    ctx.strokeStyle = rad === 240 || rad === 156 ? gold : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = rad === 240 ? 6 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 12 radial sanctuary spokes
  ctx.strokeStyle = 'rgba(229, 184, 75, 0.26)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
    ctx.lineTo(cx + Math.cos(a) * 244, cy + Math.sin(a) * 244);
    ctx.stroke();
  }

  // Inner glowing team sigil ring
  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 130);
  glow.addColorStop(0, isOrder ? 'rgba(56, 189, 248, 0.36)' : 'rgba(248, 113, 113, 0.36)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 130, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rim;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, 0, Math.PI * 2);
  ctx.stroke();

  return finalizeTexture(canvas, 1, 1);
}

export function createWaterTexture(): THREE.CanvasTexture {
  const pair = makeCanvas(512);
  if (!pair) return new THREE.CanvasTexture(document.createElement('canvas'));
  const [canvas, ctx] = pair;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#0d5673');
  grad.addColorStop(0.25, '#1783a8');
  grad.addColorStop(0.5, '#22a6cc');
  grad.addColorStop(0.75, '#1783a8');
  grad.addColorStop(1, '#0d5673');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Flowing wave caustics + shoreline foam lines
  ctx.strokeStyle = 'rgba(176, 246, 255, 0.42)';
  ctx.lineWidth = 3;
  for (let y = 16; y < 512; y += 30) {
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 28) {
      const wy = y + Math.sin((x / 512) * Math.PI * 4 + y) * 7;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(210, 248, 255, 0.38)';
  ctx.fillRect(0, 0, 12, 512);
  ctx.fillRect(500, 0, 12, 512);

  return finalizeTexture(canvas, 1, 14);
}

export function createMasonryTexture(baseColor = '#464d5c', trimColor = '#c29848'): THREE.CanvasTexture {
  const pair = makeCanvas(256);
  if (!pair) return new THREE.CanvasTexture(document.createElement('canvas'));
  const [canvas, ctx] = pair;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(15, 20, 30, 0.48)';
  ctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const xOff = (y / 32) % 2 === 0 ? 0 : 32;
    for (let x = xOff; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 32);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x + 2, y + 2, 60, 5);
    }
  }

  ctx.fillStyle = trimColor;
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 244, 256, 12);

  return finalizeTexture(canvas, 2, 2);
}

let cachedGlowTex: THREE.CanvasTexture | null = null;
let cachedBeamTex: THREE.CanvasTexture | null = null;
let cachedEnvTex: THREE.CanvasTexture | null = null;

/** Soft radial glow texture for additive crystal/lantern bloom halos and spell flares */
export function createSoftGlowTexture(): THREE.CanvasTexture | null {
  if (cachedGlowTex) return cachedGlowTex;
  const pair = makeCanvas(128);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.2)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedGlowTex = tex;
  return tex;
}

/** Soft vertical energy pillar alphaMap (grayscale luminance: black=transparent, white=opaque) */
export function createBeamGradientTexture(): THREE.CanvasTexture | null {
  if (cachedBeamTex) return cachedBeamTex;
  const pair = makeCanvas(128);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  // Solid black background -> 0.0 alpha everywhere by default
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 128, 128);

  // Draw vertical energy streaks first on pure black
  for (let x = 4; x < 128; x += 16) {
    const sGrad = ctx.createLinearGradient(x, 0, x + 10, 0);
    sGrad.addColorStop(0, '#000000');
    sGrad.addColorStop(0.5, '#d8d8d8');
    sGrad.addColorStop(1, '#000000');
    ctx.fillStyle = sGrad;
    ctx.fillRect(x, 0, 10, 128);
  }

  // Multiply by vertical feathered luminance envelope (fades cleanly to black at top & base)
  ctx.globalCompositeOperation = 'multiply';
  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, '#000000');
  vGrad.addColorStop(0.22, '#2a2a2a');
  vGrad.addColorStop(0.68, '#b8b8b8');
  vGrad.addColorStop(0.9, '#ffffff');
  vGrad.addColorStop(1.0, '#000000');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedBeamTex = tex;
  return tex;
}

/** Ornate stone compass-rose bridge medallion for river crossing plazas */
export function createBridgeMedallionTexture(): THREE.CanvasTexture | null {
  const pair = makeCanvas(512);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const cx = 256;
  const cy = 256;

  // Warm carved slate base
  const bg = ctx.createRadialGradient(cx, cy, 24, cx, cy, 260);
  bg.addColorStop(0, '#7a8394');
  bg.addColorStop(0.65, '#626c7e');
  bg.addColorStop(1, '#4b5568');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Radial masonry wedges
  ctx.strokeStyle = 'rgba(20, 26, 38, 0.42)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
    ctx.lineTo(cx + Math.cos(a) * 252, cy + Math.sin(a) * 252);
    ctx.stroke();
  }

  // Concentric stone rings + burnished gold filigree
  for (const [r, col, lw] of [
    [232, '#e5b84b', 7],
    [186, 'rgba(25, 32, 46, 0.45)', 4],
    [136, 'rgba(229, 184, 75, 0.65)', 5],
    [76, '#e5b84b', 5],
  ] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 8-point gilded arcane star at bridge center
  ctx.fillStyle = 'rgba(230, 185, 76, 0.36)';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rad = i % 2 === 0 ? 118 : 48;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  return finalizeTexture(canvas, 1, 1);
}

/** Procedural Equirectangular sky/sun/canyon reflection map so metallic PBR armor & gold gleam richly */
export function createEnvironmentTexture(): THREE.CanvasTexture | null {
  if (cachedEnvTex) return cachedEnvTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const sky = ctx.createLinearGradient(0, 0, 0, 128);
  sky.addColorStop(0, '#4f8bd4');
  sky.addColorStop(0.32, '#8ac6f5');
  sky.addColorStop(0.49, '#fff1cf');
  sky.addColorStop(0.56, '#487354');
  sky.addColorStop(1, '#1d3228');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 256, 128);

  // Warm golden sun specular hotspot
  const sun = ctx.createRadialGradient(178, 36, 4, 178, 36, 44);
  sun.addColorStop(0, 'rgba(255, 252, 232, 1.0)');
  sun.addColorStop(0.35, 'rgba(255, 224, 150, 0.72)');
  sun.addColorStop(1, 'rgba(255, 220, 150, 0.0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 256, 128);

  // Cool azure rim reflection on opposite horizon
  const cool = ctx.createRadialGradient(54, 46, 4, 54, 46, 38);
  cool.addColorStop(0, 'rgba(130, 220, 255, 0.85)');
  cool.addColorStop(1, 'rgba(130, 220, 255, 0.0)');
  ctx.fillStyle = cool;
  ctx.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedEnvTex = tex;
  return tex;
}
