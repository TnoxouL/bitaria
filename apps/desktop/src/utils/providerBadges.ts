export interface SourceManagerPrefs {
  primaryProvider: string;
  showSupplementBadge: boolean;
  enableDedupHook: boolean;
  enableQualityFirstHook: boolean;
  enableFallbackHook: boolean;
}

const PREFS_KEY = "bitaria.sourceManager.prefs";

const DEFAULT_PREFS: SourceManagerPrefs = {
  primaryProvider: "netease",
  showSupplementBadge: true,
  enableDedupHook: true,
  enableQualityFirstHook: true,
  enableFallbackHook: true,
};

let cachedPrefs: SourceManagerPrefs | null = null;

export function readSourceManagerPrefs(): SourceManagerPrefs {
  if (cachedPrefs !== null) return cachedPrefs;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SourceManagerPrefs>;
      cachedPrefs = { ...DEFAULT_PREFS, ...parsed };
      return cachedPrefs;
    }
  } catch {
    return DEFAULT_PREFS;
  }
  cachedPrefs = DEFAULT_PREFS;
  return cachedPrefs;
}

export function writeSourceManagerPrefs(next: Partial<SourceManagerPrefs>): SourceManagerPrefs {
  const merged: SourceManagerPrefs = { ...readSourceManagerPrefs(), ...next };
  cachedPrefs = merged;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  } catch {
    return merged;
  }
  return merged;
}

export function isSupplementTrack(providerId?: string | null): boolean {
  const pid = (providerId ?? "netease").trim().toLowerCase();
  if (!pid) return false;
  const prefs = readSourceManagerPrefs();
  if (!prefs.showSupplementBadge) return false;
  return pid !== prefs.primaryProvider.trim().toLowerCase();
}

export function formatProviderLabel(providerId?: string | null): string {
  const pid = (providerId ?? "netease").trim().toLowerCase();
  if (pid === "netease" || pid === "") return "网易云";
  if (pid === "local") return "本地";
  if (pid === "subsonic" || pid === "navidrome") return "Navidrome";
  if (pid === "qq" || pid === "qqmusic") return "QQ音乐";
  if (pid === "migu") return "咪咕";
  if (pid === "qobuz") return "Qobuz";
  if (pid === "tidal") return "Tidal";
  return providerId?.trim() || "补充源";
}

export function formatProviderCornerMark(providerId?: string | null): string {
  const pid = (providerId ?? "netease").trim().toLowerCase();
  if (pid === "netease" || pid === "") return "网";
  if (pid === "local") return "本";
  if (pid === "subsonic" || pid === "navidrome") return "N";
  if (pid === "qq" || pid === "qqmusic") return "Q";
  if (pid === "migu") return "咪";
  return pid.slice(0, 1).toUpperCase();
}
