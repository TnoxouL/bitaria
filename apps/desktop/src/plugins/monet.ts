import { bitariaApi } from "../api";

export interface MonetPalette {
  hue: number;
  accentDark: string;
  accentLight: string;
  surfaceDark: string;
  elevatedDark: string;
  surfaceLight: string;
  elevatedLight: string;
  containerDark: string;
  containerLight: string;
  glow: string;
}

const DEFAULT_MONET: MonetPalette = {
  hue: 210,
  accentDark: "hsl(210 86% 74%)",
  accentLight: "hsl(210 74% 40%)",
  surfaceDark: "hsl(210 26% 8%)",
  elevatedDark: "hsl(210 22% 13%)",
  surfaceLight: "hsl(210 42% 94%)",
  elevatedLight: "hsl(210 55% 98%)",
  containerDark: "hsl(210 42% 24%)",
  containerLight: "hsl(210 68% 88%)",
  glow: "hsl(210 85% 65%)",
};

const paletteCache = new Map<string, MonetPalette>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [Math.round(h * 60), s, l];
}

function buildPaletteFromHue(hue: number): MonetPalette {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  return {
    hue: h,
    accentDark: `hsl(${h} 86% 74%)`,
    accentLight: `hsl(${h} 72% 40%)`,
    surfaceDark: `hsl(${h} 28% 8%)`,
    elevatedDark: `hsl(${h} 24% 13%)`,
    surfaceLight: `hsl(${h} 40% 94%)`,
    elevatedLight: `hsl(${h} 50% 98%)`,
    containerDark: `hsl(${h} 44% 24%)`,
    containerLight: `hsl(${h} 66% 88%)`,
    glow: `hsl(${h} 88% 66%)`,
  };
}

function sampleImageDataUrl(src: string): Promise<MonetPalette | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        const buckets = new Float64Array(36);
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 180) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 0.12 || l > 0.9) continue;
          const weight = s * s * (1 - Math.abs(l - 0.5) * 1.1);
          const idx = Math.floor(((h % 360) + 360) % 360 / 10) % 36;
          buckets[idx] += weight;
        }
        let bestIdx = 21;
        let bestWeight = 0;
        for (let i = 0; i < 36; i++) {
          if (buckets[i] > bestWeight) {
            bestWeight = buckets[i];
            bestIdx = i;
          }
        }
        resolve(bestWeight > 0.02 ? buildPaletteFromHue(bestIdx * 10 + 5) : null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export interface CoverVinylPalette {
  primary: string;
  secondary: string;
  accent: string;
  deep: string;
}

const DEFAULT_VINYL_PALETTE: CoverVinylPalette = {
  primary: "hsl(340 72% 58%)",
  secondary: "hsl(28 76% 58%)",
  accent: "hsl(320 92% 76%)",
  deep: "hsl(335 28% 14%)",
};

const vinylPaletteCache = new Map<string, CoverVinylPalette>();

function sampleVinylPalette(src: string): Promise<CoverVinylPalette | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 28;
        canvas.height = 28;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 28, 28);
        const data = ctx.getImageData(0, 0, 28, 28).data;
        const buckets = Array.from({ length: 36 }, (_, idx) => ({
          idx,
          weight: 0,
          satSum: 0,
          lightSum: 0,
          count: 0,
        }));
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 180) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 0.08 || l > 0.94) continue;
          const weight = (0.15 + s * s) * (1 - Math.abs(l - 0.52) * 0.9);
          const idx = Math.floor(((h % 360) + 360) % 360 / 10) % 36;
          buckets[idx].weight += weight;
          buckets[idx].satSum += s;
          buckets[idx].lightSum += l;
          buckets[idx].count += 1;
        }
        buckets.sort((a, b) => b.weight - a.weight);
        const first = buckets[0];
        if (!first || first.weight <= 0.01) {
          resolve(null);
          return;
        }
        const second =
          buckets.find((b) => {
            if (b.weight <= 0.005) return false;
            const diff = Math.abs(b.idx - first.idx);
            return Math.min(diff, 36 - diff) >= 4;
          }) ?? {
            idx: (first.idx + 4) % 36,
            satSum: first.satSum,
            lightSum: first.lightSum,
            count: first.count || 1,
          };
        const third =
          buckets.find((b) => {
            if (b.weight <= 0.004) return false;
            const d1 = Math.abs(b.idx - first.idx);
            const d2 = Math.abs(b.idx - second.idx);
            return Math.min(d1, 36 - d1) >= 4 && Math.min(d2, 36 - d2) >= 4;
          }) ?? {
            idx: (first.idx + 31) % 36,
            satSum: first.satSum,
            lightSum: first.lightSum,
            count: first.count || 1,
          };

        const h1 = first.idx * 10 + 5;
        const s1 = Math.round(Math.min(92, Math.max(46, (first.satSum / Math.max(1, first.count)) * 100)));
        const l1 = Math.round(Math.min(68, Math.max(44, (first.lightSum / Math.max(1, first.count)) * 100)));

        const h2 = second.idx * 10 + 5;
        const s2 = Math.round(Math.min(88, Math.max(42, (second.satSum / Math.max(1, second.count)) * 100)));
        const l2 = Math.round(Math.min(64, Math.max(38, (second.lightSum / Math.max(1, second.count)) * 100)));

        const h3 = third.idx * 10 + 5;
        resolve({
          primary: `hsl(${h1} ${s1}% ${l1}%)`,
          secondary: `hsl(${h2} ${s2}% ${l2}%)`,
          accent: `hsl(${h3} ${Math.min(96, s1 + 12)}% ${Math.min(82, l1 + 18)}%)`,
          deep: `hsl(${h1} ${Math.min(40, Math.round(s1 * 0.48))}% 13%)`,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function extractCoverVinylPalette(imageUrl: string | null): Promise<CoverVinylPalette> {
  if (!imageUrl) return DEFAULT_VINYL_PALETTE;
  const cached = vinylPaletteCache.get(imageUrl);
  if (cached) return cached;

  let sampled: CoverVinylPalette | null = null;
  try {
    const dataUrl = await bitariaApi.fetchImageDataUrl(imageUrl);
    sampled = await sampleVinylPalette(dataUrl);
  } catch {
    sampled = await sampleVinylPalette(imageUrl);
  }

  const result = sampled ?? DEFAULT_VINYL_PALETTE;
  vinylPaletteCache.set(imageUrl, result);
  return result;
}

export async function extractMonetPalette(imageUrl: string | null): Promise<MonetPalette> {
  if (!imageUrl) return DEFAULT_MONET;
  const cached = paletteCache.get(imageUrl);
  if (cached) return cached;

  let sampled: MonetPalette | null = null;
  try {
    const dataUrl = await bitariaApi.fetchImageDataUrl(imageUrl);
    sampled = await sampleImageDataUrl(dataUrl);
  } catch {
    sampled = await sampleImageDataUrl(imageUrl);
  }

  const finalPalette = sampled ?? DEFAULT_MONET;
  paletteCache.set(imageUrl, finalPalette);
  return finalPalette;
}
