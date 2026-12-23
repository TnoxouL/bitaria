import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type UiLanguagePref = "auto" | "zh-CN" | "en-US";
export type ResolvedLocale = "zh-CN" | "en-US";

const STORAGE_KEY = "bitaria:ui-lang:v1";

function detectSystemLocale(): ResolvedLocale {
  if (typeof navigator === "undefined") return "zh-CN";
  const lang = (navigator.language || "").toLowerCase();
  return lang.startsWith("zh") ? "zh-CN" : "en-US";
}

function loadLanguagePref(): UiLanguagePref {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "zh-CN" || raw === "en-US" || raw === "auto") return raw;
  } catch {
    return "auto";
  }
  return "auto";
}

export interface UiDictionary {
  nav: {
    home: string;
    discover: string;
    playlists: string;
    downloads: string;
    back: string;
    searchPlaceholder: string;
    login: string;
    settings: string;
  };
  settings: {
    title: string;
    sections: {
      general: string;
      system: string;
      playback: string;
      shortcuts: string;
      audio_cache: string;
      lyrics: string;
      plugins: string;
      about: string;
    };
    generalCardTitle: string;
    languageTitle: string;
    languageDesc: string;
    languageAuto: string;
    languageZh: string;
    languageEn: string;
    fontTitle: string;
    fontDesc: string;
    reduceMotionTitle: string;
    reduceMotionDesc: string;
  };
  assoc: {
    title: string;
    desc: string;
    losslessOnly: string;
    selectAll: string;
    clearAll: string;
    unsupported: string;
    selectedSummary: (count: number, total: number) => string;
    apply: string;
    applying: string;
    appliedMsg: (exts: string[]) => string;
    clearedMsg: string;
    failedPrefix: string;
  };
}

const ZH_CN: UiDictionary = {
  nav: {
    home: "首页",
    discover: "发现",
    playlists: "歌单",
    downloads: "下载",
    back: "返回上一页",
    searchPlaceholder: "搜索音乐、歌手、专辑或歌单 (Ctrl+K)",
    login: "登录",
    settings: "设置",
  },
  settings: {
    title: "设置",
    sections: {
      general: "账号与常规",
      system: "系统",
      playback: "播放",
      shortcuts: "快捷键",
      audio_cache: "音质与缓存",
      lyrics: "桌面歌词",
      plugins: "插件与商店",
      about: "关于",
    },
    generalCardTitle: "常规与显示",
    languageTitle: "界面语言",
    languageDesc: "支持简体中文与英文，切换后立即生效并保存到本地配置",
    languageAuto: "跟随系统 (Auto)",
    languageZh: "简体中文",
    languageEn: "English",
    fontTitle: "界面字体选择",
    fontDesc: "修改全局文字渲染字体族，切换后立即生效并保存到本地配置",
    reduceMotionTitle: "禁用界面过渡与动效",
    reduceMotionDesc: "减少页面切换、黑胶旋转与光效动画，降低低功耗设备的图形资源占用",
  },
  assoc: {
    title: "音频文件关联（可选）",
    desc: "绝不强制劫持系统默认播放器；勾选并应用后，可在资源管理器直接双击以 BitAria 打开对应格式",
    losslessOnly: "仅选无损",
    selectAll: "全选",
    clearAll: "全部取消",
    unsupported: "当前操作系统请通过系统文件管理器的“打开方式”将音频文件关联至 BitAria。",
    selectedSummary: (c, t) => `当前已选 ${c} / ${t} 项（仅写入当前用户配置，无需管理员权限）`,
    apply: "应用文件关联",
    applying: "正在应用...",
    appliedMsg: (exts) => `已关联 ${exts.map((e) => `.${e}`).join(" / ")} 音频格式`,
    clearedMsg: "已清除 BitAria 的音频文件格式关联",
    failedPrefix: "更新文件关联失败：",
  },
};

const EN_US: UiDictionary = {
  nav: {
    home: "Home",
    discover: "Discover",
    playlists: "Playlists",
    downloads: "Downloads",
    back: "Go Back",
    searchPlaceholder: "Search tracks, artists, albums or playlists (Ctrl+K)",
    login: "Sign In",
    settings: "Settings",
  },
  settings: {
    title: "Settings",
    sections: {
      general: "Account & General",
      system: "System",
      playback: "Playback",
      shortcuts: "Shortcuts",
      audio_cache: "Audio & Cache",
      lyrics: "Desktop Lyrics",
      plugins: "Plugins & Store",
      about: "About",
    },
    generalCardTitle: "General & Display",
    languageTitle: "Interface Language",
    languageDesc: "Switch between English and Simplified Chinese immediately",
    languageAuto: "Follow System (Auto)",
    languageZh: "简体中文",
    languageEn: "English",
    fontTitle: "Interface Font Family",
    fontDesc: "Customize global UI typography; changes apply immediately",
    reduceMotionTitle: "Reduce Motion & Transitions",
    reduceMotionDesc: "Minimize route transitions, vinyl spin, and ambient animations",
  },
  assoc: {
    title: "Audio File Associations (Optional)",
    desc: "Never forced. Select formats below to open them with BitAria from your file manager.",
    losslessOnly: "Lossless Only",
    selectAll: "Select All",
    clearAll: "Clear All",
    unsupported: "On this OS, please use your file manager's 'Open With' menu to associate files.",
    selectedSummary: (c, t) => `${c} / ${t} selected (current user only, no admin required)`,
    apply: "Apply Associations",
    applying: "Applying...",
    appliedMsg: (exts) => `Associated ${exts.map((e) => `.${e}`).join(" / ")} with BitAria`,
    clearedMsg: "Cleared BitAria audio file associations",
    failedPrefix: "Failed to update file associations: ",
  },
};

interface I18nContextValue {
  pref: UiLanguagePref;
  locale: ResolvedLocale;
  setPref: (next: UiLanguagePref) => void;
  t: UiDictionary;
}

const I18nContext = createContext<I18nContextValue>({
  pref: "auto",
  locale: "zh-CN",
  setPref: () => {},
  t: ZH_CN,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<UiLanguagePref>(loadLanguagePref);
  const locale: ResolvedLocale = pref === "auto" ? detectSystemLocale() : pref;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setPref = (next: UiLanguagePref) => {
    setPrefState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      return;
    }
  };

  const value = useMemo<I18nContextValue>(
    () => ({
      pref,
      locale,
      setPref,
      t: locale === "en-US" ? EN_US : ZH_CN,
    }),
    [pref, locale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
