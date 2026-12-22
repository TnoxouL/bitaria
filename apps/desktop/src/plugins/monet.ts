export interface MonetPalette {
  hue: number;
  accentDark: string;
  accentLight: string;
  surfaceDark: string;
  surfaceLight: string;
  glow: string;
}

const DEFAULT_MONET: MonetPalette = {
  hue: 205,
  accentDark: "#7dd3fc",
  accentLight: "#0284c7",
  surfaceDark: "hsl(205 26% 11%)",
  surfaceLight: "hsl(205 42% 95%)",
  glow: "hsl(205 78% 66%)",
};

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
    accentDark: `hsl(${h} 82% 72%)`,
    accentLight: `hsl(${h} 72% 40%)`,
    surfaceDark: `hsl(${h} 24% 11%)`,
    surfaceLight: `hsl(${h} 38% 95%)`,
    glow: `hsl(${h} 85% 65%)`,
  };
}

export function extractMonetPalette(imageUrl: string | null): Promise<MonetPalette> {
  if (!imageUrl) return Promise.resolve(DEFAULT_MONET);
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
          resolve(DEFAULT_MONET);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let bestScore = -1;
        let bestHue = DEFAULT_MONET.hue;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 0.14 || l > 0.88) continue;
          const score = s * (1 - Math.abs(l - 0.52));
          if (score > bestScore) {
            bestScore = score;
            bestHue = h;
          }
        }
        resolve(buildPaletteFromHue(bestHue));
      } catch {
        resolve(DEFAULT_MONET);
      }
    };
    img.onerror = () => resolve(DEFAULT_MONET);
    img.src = imageUrl;
  });
}
