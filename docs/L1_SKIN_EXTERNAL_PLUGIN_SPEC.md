# BitAria L1 界面与皮肤外置插件加载规范（设计草案）

本文档定义 BitAria 桌面端 **L1 独立视口插件（沉浸式播放页皮肤、配色令牌包与后续扩展视口）** 的三端统一外置目录规范、安全沙箱边界与官方内置皮肤迁移路线，与 [UI_AND_LAYOUT_ARCHITECTURE.md](file:///home/Akira/Projects/hifloom/bitaria/docs/UI_AND_LAYOUT_ARCHITECTURE.md) 和 [PROVIDER_PLUGIN_ARCHITECTURE.md](file:///home/Akira/Projects/hifloom/bitaria/docs/PROVIDER_PLUGIN_ARCHITECTURE.md) 保持完全一致的目录与分发约定。

## 一、三端统一目录结构

与 L3 外置声源包（`<config_dir>/plugins/providers/<id>/`）完全对称，L1 外置皮肤统一存放在用户配置目录下：

| 平台 | 用户外置皮肤目录（可热加载、可卸载、可替换） | 随安装包携带的默认种子目录（只读） |
| --- | --- | --- |
| **Windows** | `%APPDATA%\BitAria\plugins\skins\<skin_id>\` | `<InstallDir>\bundled-skins\<skin_id>\`（NSIS 同时写入用户目录） |
| **Linux** | `${XDG_CONFIG_HOME:-~/.config}/bitaria/plugins/skins/<skin_id>/` | `/usr/share/bitaria/bundled-skins/<skin_id>/`（AppImage 为 `$APPDIR/usr/share/bitaria/bundled-skins/`） |
| **macOS** | `~/.config/bitaria/plugins/skins/<skin_id>/` | `BitAria.app/Contents/Resources/bundled-skins/<skin_id>/` |

启动时由宿主执行与 L3 相同的种子同步机制：若用户目录下不存在 `<skin_id>` 且未标记主动卸载（`.uninstalled-<skin_id>`），则自动从 `bundled-skins` 释放，保证三端开箱即用且卸载后不会复活。

## 二、外置皮肤包清单规范（`manifest.json`）

每个外置皮肤包为一个独立目录或 `.zip` 压缩包，根目录必须包含 `manifest.json`：

```json
{
  "id": "official.material-you-nowplaying",
  "version": "1.0.0",
  "name": "Material You 莫奈全面美化",
  "author": "BitAria Official",
  "slot": "nowPlaying",
  "supportsModes": ["dark", "light"],
  "kind": "declarative-tokens",
  "entry": {
    "tokens": "tokens.json",
    "stylesheet": "theme.css"
  },
  "settingsSchema": [
    {
      "key": "layoutMode",
      "label": "页面布局",
      "type": "select",
      "default": "dual",
      "options": ["dual", "card", "lyrics"]
    }
  ]
}
```

## 三、两级安全能力模型

为了兼顾「零崩溃风险」与「高度可定制」，L1 外置插件按能力分为两级：

1. **一级：声明式令牌与样式包（Declarative Skin Pack，优先落地）**
   - 仅包含 `manifest.json`、`tokens.json`（明暗两套 CSS 变量、色板、圆角、模糊与动效参数）和受限的 `theme.css`（仅允许作用域限定在 `[data-bitaria-skin="<id>"]` 内的样式规则，禁止 `@import` 外部网络资源）。
   - 适用于：深渊极光、京都绯红、杂志暖白等所有主题配色与沉浸页视觉变体。
   - **安全保障**：无任意 JS 执行权限，无法窃取凭据、无法破坏主壳层布局或快捷键，支持零重启毫秒级热重载。

2. **二级：沙箱化自定义视口组件（Sandboxed Viewport Bundle，后续扩展）**
   - 适用于需要自定义 Canvas/WebGL 动画的沉浸页皮肤或音频频谱可视化器。
   - 运行在受限的独立视口容器（隔离 iframe / 严格 CSP，禁用 `window.__TAURI__` 直接调用），仅通过宿主桥接的只读状态通道（曲目元数据、封面 Data URL、播放进度、逐字歌词帧、音频频谱帧）与白名单控制指令（`play` / `pause` / `next` / `prev` / `seek` / `toggleLike`）交互。

## 四、官方内置皮肤迁出路线

1. **阶段 1（声明式令牌包外置化 — 已完成）**：已将 `official.abyss-aurora`、`official.kyoto-crimson`、`official.editorial-cream` 拆分为 `plugins/skins/` 标准目录包；内核实现目录扫描、安全样式校验与三端 `bundled-skins/` 种子同步；宿主暴露 `list_skin_packages`、`pick_skin_package_file`、`install_skin_package`、`uninstall_skin_package` 命令；Windows / Linux / macOS 三端脚本与多平台 CI 已统一对齐。
2. **阶段 2（沉浸页皮肤配置外置化）**：将 `official.material-you-nowplaying` 与默认黑胶杂志的视觉预设与配置 schema 外置，并支持用户导入社区 `.zip` 皮肤包。
3. **阶段 3（可视化视口插件）**：开放音频频谱/示波器低延迟帧桥接协议，允许第三方编写独立可视化 L1 插件。

## 五、明确排除在外的能力边界

- **主壳层导航、顶栏、窗口边框、系统托盘与全局快捷键**不纳入外置 L1 插件范围，继续由本体以内置预设方式提供，避免升级破坏与窗口交互异常（详见 [UI_AND_LAYOUT_ARCHITECTURE.md](file:///home/Akira/Projects/hifloom/bitaria/docs/UI_AND_LAYOUT_ARCHITECTURE.md)）。
