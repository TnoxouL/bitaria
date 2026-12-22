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
