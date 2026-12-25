# BitAria v0.7.0 规格书：主界面壳层布局插件与布局绑定机制

## 1. 目标与背景

`v0.6.x` 已完成「L1 播放页美化 + L2 功能增强 + L3 多音源提供方」三层插件化。`v0.7.0` 进一步将主界面壳层排布解耦为标准 L1 布局插槽（`mainShell`），并引入**插件与布局的绑定适配机制**，实现：

1. 用户可在「插件与商店」中安装、热切换不同的主界面布局形态（如默认黑胶双栏工作台 vs 经典左栏底栏布局），切换时播放与队列零中断。
2. 视觉美化、主题皮肤或局部扩展插件可显式声明自己适配或绑定的布局，避免为特定布局定制的插件套用在其他布局上出现错位或样式失效。
3. 所有布局插件共享同一套业务状态、快捷键、无边框窗口拖拽命中区与异常熔断回退保障。

---

## 2. 架构设计

### 2.1 主壳层插槽契约（`mainShell`）

- 复用 `PluginSlotName` 中已预留的 `"mainShell"` 插槽。
- 内置默认骨架抽离为 `builtin.shell-vinyl-split`（顶部导航 + 左侧内容工作区 + 右侧常驻播放/歌词舞台），始终作为零配置默认项与异常熔断回退目标，不在商店列表重复出现。
- `App.tsx` 负责维护核心状态、事件订阅、全局快捷键与弹窗/沉浸层挂载，向 `mainShell` 传入强类型 `MainShellSlotProps`：
  - `nav`：当前路由、可跳转视图、返回栈、用户歌单摘要（供左侧导航栏直接展示歌单）；
  - `search`：搜索框值、提交回调与热搜入口；
  - `account`：主音源账号信息、官方 VIP 图标与设置入口；
  - `windowControls`：无边框拖拽区域属性、最小化/最大化/关闭回调、明暗切换开关；
  - `mainContent`：当前路由对应的工作区 ReactNode（首页、发现、歌单、下载、搜索、评论、设置等）；
  - `playback`：当前播放状态、曲目、歌词、信号路径、频谱、队列与全套控制回调（播放/暂停、切歌、拖拽、模式/心动切换、喜欢、音质/DSP 面板开关、进入沉浸播放页）。
- 壳层最外层由 `SlotBoundary` 包裹：若外部布局插件渲染抛错，自动熔断回退至 `builtin.shell-vinyl-split` 并提示用户。

### 2.2 插件绑定布局机制（Layout Binding）

在 `PluginManifestV1` 与前端插件定义中新增布局适配声明：

```ts
export type PluginLayoutBindingMode = "any" | "preferred" | "required";

export interface PluginLayoutBinding {
  compatibleLayouts?: string[];
  preferredLayout?: string;
  layoutMode?: PluginLayoutBindingMode;
}
```

宿主调度规则：

| `layoutMode` | 语义 | 启用该插件时 | 用户切走当前布局时 |
| --- | --- | --- | --- |
| `"any"`（默认） | 通用适配所有布局 | 直接启用，无额外干预 | 保持启用 |
| `"preferred"` | 推荐搭配特定布局，但兼容其他布局 | 若当前布局不在 `compatibleLayouts` 中，弹出带「切换到推荐布局」按钮的轻提示 | 保持启用，仅在商店卡片标明推荐布局 |
| `"required"` | 强绑定特定布局（专为该布局结构定制） | 自动提示并一键切换至 `preferredLayout`（或 `compatibleLayouts[0]`） | 自动挂起（暂停生效）并记录挂起状态；切回兼容布局时自动恢复 |

持久化扩展：
- `PersistedPluginsState` 中的 `active_slot_ids["mainShell"]` 记录当前生效布局 ID；
- 新增 `suspended_by_layout?: Record<string, string>` 记录因布局切换而自动挂起的强绑定插件，切回后无感恢复。

### 2.3 首批官方布局插件

- **`official.layout-classic-sidebar`（经典三段式布局）**
  - **左侧可折叠导航栏**：首页、发现、歌单、本地与下载，下方直接展示「我喜欢的音乐」与自建/收藏歌单快捷入口；
  - **顶部精简控制栏**：前进/后退、全局搜索框、明暗切换、主音源头像与官方 VIP 标识、设置与窗口控制按钮；
  - **中央宽屏内容区**：全宽展示歌单详情、发现页、搜索结果与设置页；
  - **底部全宽播放控制条**：左侧封面缩略图（点击展开沉浸页）+ 歌名/歌手/喜欢，中间播放控制 + 细长进度条，右侧 `192k/24b` 信号路径、音质、DSP 均衡器、播放模式/心动模式、桌面歌词与队列抽屉入口。
  - 完全适配亮/暗双主题、全局主题强调色与 `official.material-you-nowplaying` 莫奈取色。

---

## 3. 实施工单拆分（Tracer-Bullet Tickets）

| 工单 | 范围 | 依赖 | 验收标准 |
| --- | --- | --- | --- |
| **T1** | `mainShell` 契约 + 布局绑定调度器 | 无 | `sdk.ts`、`registry.tsx`、`PersistedPluginsState` 支持 `mainShell` 与 `any / preferred / required` 三态调度及自动挂起/恢复；单测全绿 |
| **T2** | `App.tsx` 主壳层解耦为 `BuiltinVinylSplitShell` | T1 | 默认双栏骨架抽离并通过 `SlotBoundary` 渲染；窗口拖拽、FancyZones、快捷键与现有全部页面零回归 |
| **T3** | 官方「经典三段式布局」插件（`official.layout-classic-sidebar`） | T2 | 左栏导航 + 顶栏控制 + 宽屏内容区 + 底栏播放条完整可用，热切换播放零中断，明暗与强调色全适配 |
| **T4** | 插件商店与布局绑定交互 UI | T1, T3 | 「插件与商店」L1 清晰区分「布局」与「美化」，卡片显示绑定布局标签，支持一键联动切换与挂起状态提示 |
| **T5** | 独立插件仓分发、注册表上架与模板更新 | T3, T4 | `official.layout-classic-sidebar` 入库 `bitaria-official-plugins` 与 `bitaria-plugins-registry`，同步更新 `UI_AND_LAYOUT_ARCHITECTURE.md` 与 `bitaria-plugin-template` |
