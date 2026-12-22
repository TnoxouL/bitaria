import type { ThemePluginDefinition, ThemeTokens } from "./sdk";

const SANS_STACK = '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';
const EDITORIAL_STACK = '"Noto Serif SC", "Songti SC", Georgia, "Times New Roman", serif';

export const BUILTIN_THEMES: ThemePluginDefinition[] = [
  {
    id: "builtin.obsidian-gallery",
    name: "曜石画廊（默认）",
    author: "BitAria",
    version: "1.0.0",
    description: "去边框深炭灰画布，配合暖金与冰蓝点缀，兼顾长时间专注听歌与视觉呼吸感。",
    colorScheme: "dark",
    builtin: true,
    tokens: {
      bgBase: "#090a0d",
      bgElevated: "#111218",
      bgGlass: "rgba(17, 18, 24, 0.78)",
      borderSubtle: "rgba(255, 255, 255, 0.07)",
      textPrimary: "#f4f4f5",
      textSecondary: "#a1a1aa",
      textMuted: "#71717a",
      accent: "#38bdf8",
      accentContrast: "#09090b",
      fontSans: SANS_STACK,
      fontEditorial: EDITORIAL_STACK,
      radiusCard: "18px",
    },
  },
  {
    id: "builtin.vinyl-warm",
    name: "暖黑黑胶",
    author: "BitAria",
    version: "1.0.0",
    description: "独立唱片店暖黑纸墨底色与琥珀金强调色，突出黑胶沉浸与杂志排版质感。",
    colorScheme: "dark",
    builtin: true,
    tokens: {
      bgBase: "#0f0e0d",
      bgElevated: "#181614",
      bgGlass: "rgba(24, 22, 20, 0.82)",
      borderSubtle: "rgba(254, 243, 199, 0.08)",
      textPrimary: "#f5f5f4",
      textSecondary: "#a8a29e",
      textMuted: "#78716c",
      accent: "#fcd34d",
      accentContrast: "#1c1917",
      fontSans: SANS_STACK,
      fontEditorial: EDITORIAL_STACK,
      radiusCard: "16px",
    },
  },
  {
    id: "builtin.swiss-paper",
    name: "瑞士暖白",
    author: "BitAria",
    version: "1.0.0",
    description: "高对比暖白纸感画布配朱红硬件指示点，灵感源自经典工业音响面板。",
    colorScheme: "light",
    builtin: true,
    tokens: {
      bgBase: "#f4f3ef",
      bgElevated: "#ffffff",
      bgGlass: "rgba(255, 255, 255, 0.86)",
      borderSubtle: "rgba(24, 24, 27, 0.1)",
      textPrimary: "#18181b",
      textSecondary: "#52525b",
      textMuted: "#71717a",
      accent: "#e63917",
      accentContrast: "#ffffff",
      fontSans: SANS_STACK,
      fontEditorial: EDITORIAL_STACK,
      radiusCard: "12px",
    },
  },
];

const CUSTOM_STYLE_ELEMENT_ID = "bitaria-theme-plugin-custom-css";

export function mergeThemeTokens(base: ThemeTokens, partial?: Partial<ThemeTokens>): ThemeTokens {
  if (!partial) {
    return base;
  }
  return {
    bgBase: partial.bgBase ?? base.bgBase,
    bgElevated: partial.bgElevated ?? base.bgElevated,
    bgGlass: partial.bgGlass ?? base.bgGlass,
    borderSubtle: partial.borderSubtle ?? base.borderSubtle,
    textPrimary: partial.textPrimary ?? base.textPrimary,
    textSecondary: partial.textSecondary ?? base.textSecondary,
    textMuted: partial.textMuted ?? base.textMuted,
    accent: partial.accent ?? base.accent,
    accentContrast: partial.accentContrast ?? base.accentContrast,
    fontSans: partial.fontSans ?? base.fontSans,
    fontEditorial: partial.fontEditorial ?? base.fontEditorial,
    radiusCard: partial.radiusCard ?? base.radiusCard,
  };
}

export function applyThemeToDocument(theme: ThemePluginDefinition): void {
  const root = document.documentElement;
  const t = theme.tokens;
  root.dataset.baTheme = theme.id;
  root.dataset.baScheme = theme.colorScheme;
  root.style.setProperty("--ba-bg-base", t.bgBase);
  root.style.setProperty("--ba-bg-elevated", t.bgElevated);
  root.style.setProperty("--ba-bg-glass", t.bgGlass);
  root.style.setProperty("--ba-border-subtle", t.borderSubtle);
  root.style.setProperty("--ba-text-primary", t.textPrimary);
  root.style.setProperty("--ba-text-secondary", t.textSecondary);
  root.style.setProperty("--ba-text-muted", t.textMuted);
  root.style.setProperty("--ba-accent", t.accent);
  root.style.setProperty("--ba-accent-contrast", t.accentContrast);
  root.style.setProperty("--ba-font-sans", t.fontSans);
  root.style.setProperty("--ba-font-editorial", t.fontEditorial);
  root.style.setProperty("--ba-radius-card", t.radiusCard);

  let styleEl = document.getElementById(CUSTOM_STYLE_ELEMENT_ID);
  if (theme.customCss && theme.customCss.trim() !== "") {
    if (styleEl === null) {
      styleEl = document.createElement("style");
      styleEl.id = CUSTOM_STYLE_ELEMENT_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = theme.customCss;
  } else if (styleEl !== null) {
    styleEl.remove();
  }
}
