import { bitariaApi } from "../api";
import { extractCoverVinylPalette, type CoverVinylPalette } from "../plugins/monet";
import type { VinylColorStyle } from "./lyricSettingsStore";

const DISC_TEX_SIZE = 512;
const textureCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 28;

function hslToRgb(h: number, sPct: number, lPct: number): [number, number, number] {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function parseHslString(hsl: string): [number, number, number] {
  const m = /hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)/i.exec(hsl);
  if (!m) return [210, 70, 55];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function parseRgbFromHsl(hsl: string): [number, number, number] {
  const [h, s, l] = parseHslString(hsl);
  return hslToRgb(h, s, l);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.min(1, Math.max(0, t));
  return [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
}

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function loadCoverImage(coverUrl: string | null): Promise<HTMLImageElement | null> {
  if (!coverUrl) return Promise.resolve(null);
  return (async () => {
    let src = coverUrl;
    try {
      src = await bitariaApi.fetchImageDataUrl(coverUrl);
    } catch {
      src = coverUrl;
    }
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  })();
}

function drawTranslucentGradient(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
) {
  const half = size / 2;
  const g1 = ctx.createLinearGradient(size * 0.85, size * 0.08, size * 0.14, size * 0.92);
  g1.addColorStop(0, p.accent);
  g1.addColorStop(0.32, p.primary);
  g1.addColorStop(0.62, p.secondary);
  g1.addColorStop(0.86, p.deep);
  g1.addColorStop(1, "#0b0b0d");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, size, size);

  const glow = ctx.createRadialGradient(
    size * 0.68,
    size * 0.24,
    size * 0.02,
    size * 0.64,
    size * 0.28,
    size * 0.56,
  );
  glow.addColorStop(0, "rgba(255,255,255,0.44)");
  glow.addColorStop(0.45, "rgba(255,255,255,0.08)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const smoke = ctx.createRadialGradient(
    size * 0.28,
    size * 0.76,
    size * 0.04,
    size * 0.28,
    size * 0.76,
    size * 0.52,
  );
  smoke.addColorStop(0, "rgba(10,10,14,0.68)");
  smoke.addColorStop(0.55, "rgba(18,16,22,0.22)");
  smoke.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = smoke;
  ctx.fillRect(0, 0, size, size);

  const rim = ctx.createRadialGradient(half, half, half * 0.86, half, half, half);
  rim.addColorStop(0, "rgba(255,255,255,0)");
  rim.addColorStop(0.85, "rgba(255,255,255,0.16)");
  rim.addColorStop(1, "rgba(255,255,255,0.34)");
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, size, size);
}

function drawMarbleField(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
  seed: number,
) {
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const cDeep = parseRgbFromHsl(p.deep);
  const cPrim = parseRgbFromHsl(p.primary);
  const cSec = parseRgbFromHsl(p.secondary);
  const cAcc = parseRgbFromHsl(p.accent);
  const phase = (seed % 360) * 0.01745;

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size - 0.5) * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size - 0.5) * 2;
      const r = Math.hypot(nx, ny);
      const a = Math.atan2(ny, nx);
      const wx = nx + 0.34 * Math.sin(ny * 3.1 + phase + r * 2.2) + 0.16 * Math.cos(a * 2 - r * 4.5);
      const wy = ny + 0.34 * Math.cos(nx * 2.9 - phase + r * 2.4) + 0.16 * Math.sin(a * 3 + r * 3.8);
      const v1 = Math.sin(wx * 3.6 + wy * 2.4 + Math.sin(wx * 2.1 - wy * 3.2)) * 0.5 + 0.5;
      const v2 = Math.cos(wx * 5.2 - wy * 4.1 + v1 * 2.6) * 0.5 + 0.5;
      const vein = Math.pow(Math.abs(Math.sin((wx * 2.2 + wy * 1.8 + v1 * 1.4) * Math.PI)), 6);

      let col = lerpRgb(cDeep, cPrim, v1);
      col = lerpRgb(col, cSec, v2 * 0.62);
      col = lerpRgb(col, cAcc, vein * 0.72);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(col[0]);
      data[idx + 1] = Math.round(col[1]);
      data[idx + 2] = Math.round(col[2]);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const rand = seededRand(seed ^ 0x9e3779b9);
  for (let i = 0; i < 160; i += 1) {
    const ang = rand() * Math.PI * 2;
    const rad = (0.21 + rand() * 0.27) * size;
    const sx = size * 0.5 + Math.cos(ang) * rad;
    const sy = size * 0.5 + Math.sin(ang) * rad;
    const sr = 0.45 + rand() * 1.35;
    ctx.fillStyle = `rgba(255,255,255,${(0.18 + rand() * 0.58).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBlurCover(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
  img: HTMLImageElement | null,
) {
  if (img) {
    ctx.save();
    ctx.filter = "blur(24px) saturate(1.42) contrast(1.06)";
    ctx.drawImage(img, -size * 0.16, -size * 0.16, size * 1.32, size * 1.32);
    ctx.restore();
    const gloss = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.14,
      size * 0.5,
      size * 0.5,
      size * 0.52,
    );
    gloss.addColorStop(0, "rgba(255,255,255,0.12)");
    gloss.addColorStop(0.7, "rgba(0,0,0,0.06)");
    gloss.addColorStop(1, "rgba(0,0,0,0.34)");
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, size, size);
  } else {
    drawTranslucentGradient(ctx, size, p);
  }
}

function drawSplatterVinyl(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
  seed: number,
) {
  const half = size / 2;
  const base = ctx.createRadialGradient(half, half, half * 0.12, half, half, half);
  base.addColorStop(0, p.deep);
  base.addColorStop(0.55, p.primary);
  base.addColorStop(1, p.deep);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const veil = ctx.createRadialGradient(half * 0.72, half * 0.65, 10, half, half, half);
  veil.addColorStop(0, "rgba(255,255,255,0.28)");
  veil.addColorStop(0.65, "rgba(255,255,255,0.06)");
  veil.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(seed);
  const colors = [p.accent, p.secondary, p.primary, "rgba(255,255,255,0.82)", p.deep];

  for (let i = 0; i < 88; i += 1) {
    const angle = rand() * Math.PI * 2;
    const startR = half * (0.34 + rand() * 0.22);
    const len = half * (0.14 + rand() * 0.44);
    const endR = Math.min(half * 0.99, startR + len);
    const color = colors[Math.floor(rand() * colors.length)];
    const thickness = 1.1 + rand() * 4.2;

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(startR, 0, endR, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.22, color);
    grad.addColorStop(0.84, color);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.45 + rand() * 0.48;
    ctx.beginPath();
    ctx.moveTo(startR, -thickness * 0.25);
    ctx.quadraticCurveTo(
      (startR + endR) * 0.55,
      -thickness * (0.9 + rand() * 0.6),
      endR,
      -thickness * 0.12,
    );
    ctx.lineTo(endR, thickness * 0.12);
    ctx.quadraticCurveTo(
      (startR + endR) * 0.55,
      thickness * (0.9 + rand() * 0.6),
      startR,
      thickness * 0.25,
    );
    ctx.closePath();
    ctx.fill();

    const drops = 1 + Math.floor(rand() * 3);
    for (let d = 0; d < drops; d += 1) {
      const dr = startR + rand() * (endR - startR);
      const dy = (rand() - 0.5) * thickness * 3.2;
      const dSize = 0.8 + rand() * 2.6;
      ctx.beginPath();
      ctx.ellipse(dr, dy, dSize * 1.4, dSize * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawSwirlField(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
  seed: number,
) {
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const cDeep = parseRgbFromHsl(p.deep);
  const cPrim = parseRgbFromHsl(p.primary);
  const cSec = parseRgbFromHsl(p.secondary);
  const cAcc = parseRgbFromHsl(p.accent);
  const phase = (seed % 360) * 0.01745;

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size - 0.5) * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size - 0.5) * 2;
      const r = Math.hypot(nx, ny);
      const a = Math.atan2(ny, nx);
      const twist = a * 3 + r * 5.8 + phase;
      const w1 = Math.sin(twist) * 0.5 + 0.5;
      const w2 = Math.cos(a * 2 - r * 4.2 + phase * 1.3) * 0.5 + 0.5;
      const ribbon = Math.pow(Math.sin(twist + w2 * 1.2) * 0.5 + 0.5, 2.2);

      let col = lerpRgb(cDeep, cPrim, w1);
      col = lerpRgb(col, cSec, w2 * 0.58);
      col = lerpRgb(col, cAcc, ribbon * 0.65);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(col[0]);
      data[idx + 1] = Math.round(col[1]);
      data[idx + 2] = Math.round(col[2]);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

function drawPrismField(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: CoverVinylPalette,
) {
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const cDeep = parseRgbFromHsl(p.deep);
  const cPrim = parseRgbFromHsl(p.primary);
  const cAcc = parseRgbFromHsl(p.accent);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size - 0.5) * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size - 0.5) * 2;
      const r = Math.hypot(nx, ny);
      const a = Math.atan2(ny, nx);
      const deg = ((a * 180) / Math.PI + 360) % 360;
      const iridescence = hslToRgb((deg * 2 + r * 140) % 360, 86, 68);
      const sheen = Math.pow(Math.abs(Math.sin(a * 2 - 0.65)), 2.6);
      const base = lerpRgb(cDeep, cPrim, Math.min(1, 0.35 + r * 0.65));
      let col = lerpRgb(base, cAcc, sheen * 0.45);
      col = lerpRgb(col, iridescence, sheen * 0.52);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(col[0]);
      data[idx + 1] = Math.round(col[1]);
      data[idx + 2] = Math.round(col[2]);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

export async function renderVinylTextureDataUrl(
  coverUrl: string | null,
  style: VinylColorStyle,
): Promise<string | null> {
  if (style === "classic") return null;
  const cacheKey = `${style}::${coverUrl ?? "__default__"}`;
  const hit = textureCache.get(cacheKey);
  if (hit) return hit;

  const palette = await extractCoverVinylPalette(coverUrl);
  const img = style === "blur" ? await loadCoverImage(coverUrl) : null;

  const canvas = document.createElement("canvas");
  canvas.width = DISC_TEX_SIZE;
  canvas.height = DISC_TEX_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const seed = hashSeed(`${coverUrl ?? "default"}::${style}`);
  if (style === "gradient") {
    drawTranslucentGradient(ctx, DISC_TEX_SIZE, palette);
  } else if (style === "marble") {
    drawMarbleField(ctx, DISC_TEX_SIZE, palette, seed);
  } else if (style === "blur") {
    drawBlurCover(ctx, DISC_TEX_SIZE, palette, img);
  } else if (style === "splatter") {
    drawSplatterVinyl(ctx, DISC_TEX_SIZE, palette, seed);
  } else if (style === "swirl") {
    drawSwirlField(ctx, DISC_TEX_SIZE, palette, seed);
  } else {
    drawPrismField(ctx, DISC_TEX_SIZE, palette);
  }

  const dataUrl = canvas.toDataURL("image/png");
  if (textureCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = textureCache.keys().next().value;
    if (oldest) textureCache.delete(oldest);
  }
  textureCache.set(cacheKey, dataUrl);
  return dataUrl;
}
