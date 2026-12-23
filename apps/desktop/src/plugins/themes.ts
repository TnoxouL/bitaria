import type { PluginColorScheme, ThemePluginDefinition, ThemeTokens } from "./sdk";

const SANS_STACK = '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';
const EDITORIAL_STACK = '"Noto Serif SC", "Songti SC", Georgia, "Times New Roman", serif';

const OBSIDIAN_DARK: ThemeTokens = {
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
};

const OBSIDIAN_LIGHT: ThemeTokens = {
  bgBase: "#f3f5f9",
  bgElevated: "#ffffff",
  bgGlass: "rgba(255, 255, 255, 0.86)",
  borderSubtle: "rgba(15, 23, 42, 0.09)",
  textPrimary: "#0f172a",
  textSecondary: "#475569",
  textMuted: "#64748b",
  accent: "#0284c7",
  accentContrast: "#ffffff",
  fontSans: SANS_STACK,
  fontEditorial: EDITORIAL_STACK,
  radiusCard: "18px",
};

const VINYL_DARK: ThemeTokens = {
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
};

const VINYL_LIGHT: ThemeTokens = {
  bgBase: "#f6f3eb",
  bgElevated: "#fffdf8",
  bgGlass: "rgba(255, 253, 248, 0.88)",
  borderSubtle: "rgba(41, 37, 36, 0.09)",
  textPrimary: "#1c1917",
  textSecondary: "#57534e",
  textMuted: "#78716c",
  accent: "#d97706",
  accentContrast: "#ffffff",
  fontSans: SANS_STACK,
  fontEditorial: EDITORIAL_STACK,
  radiusCard: "16px",
};

const SWISS_LIGHT: ThemeTokens = {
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
};

const SWISS_DARK: ThemeTokens = {
  bgBase: "#0c0c0e",
  bgElevated: "#151518",
  bgGlass: "rgba(21, 21, 24, 0.82)",
  borderSubtle: "rgba(255, 255, 255, 0.08)",
  textPrimary: "#f4f4f5",
  textSecondary: "#a1a1aa",
  textMuted: "#71717a",
  accent: "#ff4d2e",
  accentContrast: "#ffffff",
  fontSans: SANS_STACK,
  fontEditorial: EDITORIAL_STACK,
  radiusCard: "12px",
};

export const BUILTIN_THEMES: ThemePluginDefinition[] = [
  {
    id: "builtin.obsidian-gallery",
    name: "曜石画廊（默认）",
    author: "BitAria",
    version: "1.1.0",
    description: "内置亮/暗双态画布与晴空蓝强调色，兼顾长时间专注听歌与视觉呼吸感。",
    colorScheme: "dark",
    builtin: true,
    tokens: OBSIDIAN_DARK,
    darkTokens: OBSIDIAN_DARK,
    lightTokens: OBSIDIAN_LIGHT,
  },
  {
    id: "builtin.vinyl-warm",
    name: "暖调黑胶",
    author: "BitAria",
    version: "1.1.0",
    description: "独立唱片店暖黑纸墨（暗）与温润羊皮纸（亮）双态配色，配琥珀金强调色。",
    colorScheme: "dark",
    builtin: true,
    tokens: VINYL_DARK,
    darkTokens: VINYL_DARK,
    lightTokens: VINYL_LIGHT,
  },
  {
    id: "builtin.swiss-paper",
    name: "瑞士工业",
    author: "BitAria",
    version: "1.1.0",
    description: "经典工业音响面板风格：高对比暖白纸感（亮）与曜黑面板（暗），配瑞士朱红强调色。",
    colorScheme: "light",
    builtin: true,
    tokens: SWISS_LIGHT,
    darkTokens: SWISS_DARK,
    lightTokens: SWISS_LIGHT,
  },
];

export function resolveThemeForScheme(
  theme: ThemePluginDefinition,
  scheme: PluginColorScheme,
): ThemePluginDefinition {
  if (scheme === "light") {
    const tokens =
      theme.lightTokens ??
      (theme.colorScheme === "light"
        ? theme.tokens
        : {
            ...OBSIDIAN_LIGHT,
            accent: theme.tokens.accent,
            accentContrast: theme.tokens.accentContrast,
            fontSans: theme.tokens.fontSans,
            fontEditorial: theme.tokens.fontEditorial,
            radiusCard: theme.tokens.radiusCard,
          });
    return { ...theme, colorScheme: "light", tokens };
  }
  const tokens =
    theme.darkTokens ??
    (theme.colorScheme === "dark"
      ? theme.tokens
      : {
          ...OBSIDIAN_DARK,
          accent: theme.tokens.accent,
          accentContrast: theme.tokens.accentContrast,
          fontSans: theme.tokens.fontSans,
          fontEditorial: theme.tokens.fontEditorial,
          radiusCard: theme.tokens.radiusCard,
        });
  return { ...theme, colorScheme: "dark", tokens };
}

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
