import type { ComponentType, ReactNode } from "react";
import type {
  AudioQualityTier,
  AuthSessionStatus,
  LocalTrackEntry,
  LyricBundle,
  NavView,
  PlayMode,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  PlaylistSummary,
  QueueSnapshot,
  TrackQualityOption,
  TrackSummary,
} from "../types";

export const PLUGIN_API_VERSION = "1" as const;
export const DEFAULT_MAIN_SHELL_ID = "builtin.shell-vinyl-split" as const;

export type PluginLayoutBindingMode = "any" | "preferred" | "required";

export interface PluginLayoutBinding {
  compatibleLayouts?: string[];
  preferredLayout?: string;
  layoutMode?: PluginLayoutBindingMode;
}

export interface MainShellProps {
  topBar: ReactNode;
  mainContent: ReactNode;
  rightStage: ReactNode;
  navView: NavView;
  onSelectView: (view: Exclude<NavView, "playlist_detail">) => void;
  canGoBack: boolean;
  onGoBack: () => void;
  canGoForward: boolean;
  onGoForward: () => void;
  playlists: PlaylistSummary[];
  onOpenPlaylist: (playlist: PlaylistSummary) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  authStatus: AuthSessionStatus | null;
  onOpenSettings: () => void;
  onOpenDsp: () => void;
  onOpenQueue: () => void;
  desktopLyricsVisible: boolean;
  onToggleDesktopLyrics: () => void;
  onOpenComments: () => void;
  onStartWindowDrag: () => void;
  windowMaximized: boolean;
  onMinimizeWindow: () => void;
  onToggleMaximizeWindow: () => void;
  onCloseWindow: () => void;
}

export type PluginSlotName =
  | "nowPlaying"
  | "lyricsRenderer"
  | "ambientBackground"
  | "desktopLyrics"
  | "mainShell";

export type PluginPermission = "read:playback" | "read:lyrics" | "control:transport" | "control:quality";

export type PluginColorScheme = "dark" | "light";

export interface ThemeTokens {
  bgBase: string;
  bgElevated: string;
  bgGlass: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentContrast: string;
  fontSans: string;
  fontEditorial: string;
  radiusCard: string;
}

export interface ThemePluginDefinition {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  colorScheme: PluginColorScheme;
  builtin?: boolean;
  tokens: ThemeTokens;
  lightTokens?: ThemeTokens;
  darkTokens?: ThemeTokens;
  customCss?: string;
  layoutBinding?: PluginLayoutBinding;
}

export interface PluginManifestV1 {
  id: string;
  name: string;
  version: string;
  apiVersion: typeof PLUGIN_API_VERSION;
  kind: "theme" | "slot" | "feature" | "provider";
  author: string;
  description: string;
  providerId?: string;
  repo?: string;
  cover?: string;
  downloadUrl?: string;
  downloads?: Record<string, string>;
  slots?: PluginSlotName[];
  colorScheme?: PluginColorScheme;
  tokens?: Partial<ThemeTokens>;
  customCss?: string;
  entry?: string;
  style?: string;
  permissions?: PluginPermission[];
  compatibleLayouts?: string[];
  preferredLayout?: string;
  layoutMode?: PluginLayoutBindingMode;
}

export interface BitAriaPluginActions {
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  prev: () => void;
  next: () => void;
  seek: (ms: number) => void;
  setQuality: (tier: AudioQualityTier) => void;
  setShowAiQualities: (enabled: boolean) => void;
  cyclePlayMode: (nextMode: PlayMode) => void;
  advancePlayMode?: () => void;
  toggleLike: (track: TrackSummary) => void;
  openComments: (track: TrackSummary) => void;
  addToPlaylist: (track: TrackSummary) => void;
  startIntelligence: (track: TrackSummary) => void;
  openListenTogether: (tab?: string) => void;
  openArtist?: (artistId: string) => void;
  openAlbum?: (albumId: string) => void;
  openNowPlaying: () => void;
  closeNowPlaying: () => void;
  toggleQueueDrawer?: () => void;
}

export interface BitAriaPluginContextValue {
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  settings: PlaybackSettings;
  lyric: LyricBundle | null;
  availableQualities: TrackQualityOption[] | null;
  localTrackMap: Map<string, LocalTrackEntry>;
  likedIds: Set<string>;
  nowPlayingOpen: boolean;
  heartbeatActive?: boolean;
  heartbeatAvailable?: boolean;
  actions: BitAriaPluginActions;
}

export interface SlotComponentProps {
  ctx: BitAriaPluginContextValue;
  shell?: MainShellProps;
}

export interface PluginSettingField {
  key: string;
  label: string;
  description?: string;
  placeholder?: string;
  kind: "toggle" | "select" | "text" | "number";
  options?: Array<{ value: string; label: string }>;
  defaultValue: boolean | string | number;
}

export interface FeaturePluginRuntimeProps {
  ctx: BitAriaPluginContextValue;
  settings: Record<string, unknown>;
  notify: (msg: string) => void;
}

export interface PluginCustomConfigProps {
  pluginId: string;
  onNotice: (msg: string) => void;
}

export interface FeaturePluginDefinition {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  category?: "feature" | "provider";
  builtin?: boolean;
  enabledByDefault: boolean;
  settingsSchema?: PluginSettingField[];
  layoutBinding?: PluginLayoutBinding;
  configComponent?: ComponentType<PluginCustomConfigProps>;
  runtimeComponent: ComponentType<FeaturePluginRuntimeProps>;
}

export interface SlotPluginDefinition {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  slot: PluginSlotName;
  builtin?: boolean;
  settingsSchema?: PluginSettingField[];
  layoutBinding?: PluginLayoutBinding;
  component: ComponentType<SlotComponentProps>;
}

export interface ManifestValidationResult {
  ok: boolean;
  manifest?: PluginManifestV1;
  error?: string;
}

const VALID_SLOTS = new Set<string>([
  "nowPlaying",
  "lyricsRenderer",
  "ambientBackground",
  "desktopLyrics",
  "mainShell",
]);

export function validatePluginManifest(raw: unknown): ManifestValidationResult {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "清单必须为 JSON 对象" };
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const version = typeof obj.version === "string" ? obj.version.trim() : "";
  const author = typeof obj.author === "string" ? obj.author.trim() : "";
  const description = typeof obj.description === "string" ? obj.description.trim() : "";
  const apiVersion = obj.apiVersion;
  const kind = obj.kind;

  if (id === "" || !/^[a-z0-9._-]+$/i.test(id)) {
    return { ok: false, error: "清单 id 缺失或包含非法字符" };
  }
  if (name === "" || version === "" || author === "") {
    return { ok: false, error: "清单缺少 name、version 或 author 字段" };
  }
  if (apiVersion !== PLUGIN_API_VERSION) {
    return { ok: false, error: `不兼容的 apiVersion，当前宿主仅支持 "${PLUGIN_API_VERSION}"` };
  }
  if (kind !== "theme" && kind !== "slot") {
    return { ok: false, error: 'kind 必须为 "theme" 或 "slot"' };
  }

  let slots: PluginSlotName[] | undefined;
  if (Array.isArray(obj.slots)) {
    const filtered = obj.slots.filter((s): s is PluginSlotName => typeof s === "string" && VALID_SLOTS.has(s));
    slots = filtered;
  }

  const colorScheme = obj.colorScheme === "light" ? "light" : "dark";
  const tokens =
    typeof obj.tokens === "object" && obj.tokens !== null ? (obj.tokens as Partial<ThemeTokens>) : undefined;
  const customCss = typeof obj.customCss === "string" ? obj.customCss : undefined;

  const compatibleLayouts = Array.isArray(obj.compatibleLayouts)
    ? obj.compatibleLayouts.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : undefined;
  const preferredLayout =
    typeof obj.preferredLayout === "string" && obj.preferredLayout.trim().length > 0
      ? obj.preferredLayout.trim()
      : undefined;
  const layoutMode: PluginLayoutBindingMode | undefined =
    obj.layoutMode === "any" || obj.layoutMode === "preferred" || obj.layoutMode === "required"
      ? obj.layoutMode
      : undefined;

  return {
    ok: true,
    manifest: {
      id,
      name,
      version,
      apiVersion: PLUGIN_API_VERSION,
      kind,
      author,
      description,
      slots,
      colorScheme,
      tokens,
      customCss,
      entry: typeof obj.entry === "string" ? obj.entry : undefined,
      style: typeof obj.style === "string" ? obj.style : undefined,
      compatibleLayouts,
      preferredLayout,
      layoutMode,
    },
  };
}
