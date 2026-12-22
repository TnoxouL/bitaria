import type { PluginSlotName, SlotPluginDefinition } from "../plugins/sdk";
import { GalleryNowPlayingSkin } from "./GalleryNowPlayingSkin";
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
