import {
  DEFAULT_MAIN_SHELL_ID,
  type PluginSlotName,
  type SlotPluginDefinition,
} from "../plugins/sdk";
import { BuiltinVinylSplitShell } from "./BuiltinVinylSplitShell";
import { ClassicSidebarShell } from "./layouts/ClassicSidebarShell";
import { MaterialYouNowPlayingSkin } from "./MaterialYouNowPlayingSkin";
import { VinylNowPlayingSkin } from "./VinylNowPlayingSkin";

export const BUILTIN_SLOT_PLUGINS: SlotPluginDefinition[] = [
  {
    id: DEFAULT_MAIN_SHELL_ID,
    name: "黑胶杂志双栏骨架（默认）",
    author: "BitAria",
    version: "1.0.0",
    description: "顶部极简导航 + 左侧工作区 + 右侧常驻播放与歌词舞台。",
    slot: "mainShell",
    builtin: true,
    component: BuiltinVinylSplitShell,
  },
  {
    id: "official.layout-classic-sidebar",
    name: "经典三段式布局（官方布局插件）",
    author: "BitAria Official",
    version: "0.7.0",
    description: "左侧可折叠导航与歌单列表 + 中央宽屏曲库 + 底部全宽播放控制条，贴近传统桌面端直觉。",
    slot: "mainShell",
    builtin: true,
    settingsSchema: [
      {
        key: "sidebarCompact",
        label: "默认收起左侧导航栏为紧凑图标模式",
        kind: "toggle",
        defaultValue: false,
      },
    ],
    component: ClassicSidebarShell,
  },
  {
    id: "builtin.vinyl-editorial",
    name: "黑胶杂志（默认）",
    author: "BitAria",
    version: "1.0.0",
    description: "暖黑编辑风排版、实体唱片套旋转黑胶与 AMLL 景深逐字歌词。",
    slot: "nowPlaying",
    builtin: true,
    component: VinylNowPlayingSkin,
  },
  {
    id: "official.material-you-nowplaying",
    name: "Material You 莫奈全面美化（官方旗舰插件）",
    author: "BitAria Official",
    version: "1.0.0",
    description: "封面动态莫奈取色驱动全站强调色，支持双栏/悬浮卡/纯歌词布局与实时外观定制。",
    slot: "nowPlaying",
    builtin: true,
    settingsSchema: [
      { key: "dynamicMonetColor", label: "随封面实时提取莫奈动态主题色", kind: "toggle", defaultValue: true },
      {
        key: "layoutStyle",
        label: "沉浸播放页布局",
        kind: "select",
        defaultValue: "split",
        options: [
          { value: "split", label: "固定全屏双栏" },
          { value: "floating", label: "悬浮莫奈卡片" },
          { value: "vinylCenter", label: "居中黑胶莫奈" },
          { value: "lyricsFocus", label: "纯歌词专注" },
        ],
      },
      {
        key: "coverStyle",
        label: "专辑封面样式",
        kind: "select",
        defaultValue: "vinyl",
        options: [
          { value: "vinyl", label: "旋转黑胶唱片" },
          { value: "squircle", label: "渐变圆角卡片" },
          { value: "elevated", label: "悬浮呼吸阴影" },
        ],
      },
      { key: "vinylSpin", label: "黑胶唱片匀速旋转与唱臂联动", kind: "toggle", defaultValue: true },
      {
        key: "backgroundStyle",
        label: "播放页背景风格",
        kind: "select",
        defaultValue: "monetGradient",
        options: [
          { value: "monetGradient", label: "莫奈动态渐变" },
          { value: "liquidGlass", label: "流体毛玻璃" },
          { value: "solidTonal", label: "纯净莫奈单色" },
        ],
      },
      {
        key: "lyricAlign",
        label: "歌词对齐方式",
        kind: "select",
        defaultValue: "left",
        options: [
          { value: "left", label: "左对齐" },
          { value: "center", label: "居中对齐" },
        ],
      },
      {
        key: "lyricScale",
        label: "歌词字号大小",
        kind: "select",
        defaultValue: "standard",
        options: [
          { value: "compact", label: "紧凑" },
          { value: "standard", label: "标准" },
          { value: "large", label: "沉浸大字" },
        ],
      },
      { key: "lyricBlur", label: "非当前行歌词景深模糊", kind: "toggle", defaultValue: true },
    ],
    component: MaterialYouNowPlayingSkin,
  },
];

export const DEFAULT_SLOT_IDS: Partial<Record<PluginSlotName, string>> = {
  mainShell: DEFAULT_MAIN_SHELL_ID,
  nowPlaying: "builtin.vinyl-editorial",
};
