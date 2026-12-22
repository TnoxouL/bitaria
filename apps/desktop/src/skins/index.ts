import type { PluginSlotName, SlotPluginDefinition } from "../plugins/sdk";
import { GalleryNowPlayingSkin } from "./GalleryNowPlayingSkin";
import { MaterialYouNowPlayingSkin } from "./MaterialYouNowPlayingSkin";
import { VinylNowPlayingSkin } from "./VinylNowPlayingSkin";

export const BUILTIN_SLOT_PLUGINS: SlotPluginDefinition[] = [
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
          { value: "split", label: "经典左右双栏" },
          { value: "floating", label: "居中大卡片悬浮" },
          { value: "lyricsFocus", label: "纯歌词沉浸专注" },
        ],
      },
      {
        key: "coverStyle",
        label: "专辑封面样式",
        kind: "select",
        defaultValue: "rounded",
        options: [
          { value: "rounded", label: "莫奈大圆角卡片" },
          { value: "elevated", label: "悬浮呼吸阴影" },
          { value: "vinyl", label: "旋转黑胶唱片" },
        ],
      },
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
    ],
    component: MaterialYouNowPlayingSkin,
  },
  {
    id: "builtin.ambient-gallery",
    name: "画廊流光",
    author: "BitAria",
    version: "1.0.0",
    description: "封面取色弥散流光背景、立体大封面与通透极简歌词舞台。",
    slot: "nowPlaying",
    builtin: true,
    component: GalleryNowPlayingSkin,
  },
];

export const DEFAULT_SLOT_IDS: Partial<Record<PluginSlotName, string>> = {
  nowPlaying: "builtin.vinyl-editorial",
};
