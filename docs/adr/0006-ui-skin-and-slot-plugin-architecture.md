# ADR 0006：桌面端用户动线布局与可插拔界面美化架构

- **状态**：已采纳
- **日期**：2026-12-22
- **适用范围**：`apps/desktop` 桌面前端及未来插件商店生态

## 1. 背景与设计目标

BitAria 的桌面前端以 Tauri 2（Windows WebView2）+ React 19 + TypeScript + Tailwind CSS 4 构建，底层已具备 FFmpeg 原生解码、DacLock 比特无损直通、动态音质探测（含 AI 升频指纹过滤）、私人漫游、心动模式、一起听、SMTC 与桌面悬浮歌词等完整能力。

早期原型与初版界面存在两类核心问题：
1. **视觉与布局问题**：采用传统左侧边栏 + 顶部信息栏 + 底部硬编码偏移（`bottom-[88px]`）全屏覆盖层，导致不同窗口高度下出现偏移黑条，且界面存在较多细边框卡片、原生 `<select>` 下拉框与符号图标，缺乏整体设计感。
2. **可扩展性问题**：界面渲染直接耦合内部组件与固定样式，未来引入多套官方主题或开放第三方美化插件与插件商店时将难以解耦。

本决策确立 BitAria 的正式桌面端动线设计，以及面向未来插件商店的**无头内核 + 主题令牌 + 视图插槽插件架构**。

## 2. 桌面端用户动线与视觉焦点规范

桌面端界面按用户打开播放器后的真实行为顺序排布视觉权重：

1. **0–3 秒（立刻出声）**：右侧常驻「正在播放与实时歌词剧场」始终位于第一视觉落点，直接提供续播、切歌、红心、音质浮层切换与信号路径状态光点；主内容区首屏优先呈现私人漫游、心动模式与每日推荐。
2. **3–30 秒（快速找歌）**：取消传统左侧边栏，将高频导航（发现 / 漫游 / 歌单 / 本地）与常驻全局搜索框直接融入无边框顶部标题栏，释放全部横向空间。
3. **工作伴随态（低干扰）**：宽屏下采用「左主浏览区 + 右常驻播放剧场」双栏布局，不跳页即可伴随查看实时歌词与采样率；窄屏下右侧剧场自动收拢为底部悬浮播放条。
4. **沉浸聆听态（仪式感）**：进入沉浸播放页后，默认采用**暖黑杂志黑胶风格**（唱片套探出缓慢旋转的黑胶质感 + 衬线大标题 + AMLL 风格景深模糊逐字歌词 + 封面取色微弱流光），顶部与底部完全采用 Flex 满视口布局，禁止硬编码像素偏移。

### 核心视觉原则
- **去边框化**：以深色/暖黑明度台阶、留白与专辑封面为主导建立层次，避免满屏 `1px` 细边框盒子。
- **Roon 式折叠信号路径**：主界面仅保留一颗带呼吸光晕的无损状态指示灯与精简规格（如 `48 kHz · 24-bit`），点击弹出 4 级端到端信号路径浮层。
- **消灭原生表单控件**：音质切换使用自定义磨砂分层浮层（区分原生无损与可选 AI 增强档位），统一使用 `lucide-react` 线性图标。

## 3. 可插拔界面美化架构（面向未来插件商店）

前端严格划分为 **无头核心层（Headless Core）** 与 **可插拔外观层（Theme & Slot Plugins）**，分三层开放能力：

### 3.1 统一状态与动作契约（`BitAriaPluginSDK`）
- 宿主在 React Context 与只读全局桥接对象中提供标准 `BitAriaPluginContextValue`（只读播放快照、队列、歌词解析结果、动态音质、信号路径、点赞状态，以及受控动作函数如 `togglePlay`、`seek`、`next`、`prev`、`setQuality`、`toggleLike`、`closeNowPlaying` 等）。
- 所有官方默认视图与第三方界面插件仅通过该契约读取数据与触发动作，**不直接调用底层 Tauri `invoke` 或操作原生文件系统**。

### 3.2 L1 级：语义设计令牌主题包（`ThemePluginManifest`）
全站关键视觉参数绑定到 `--ba-*` CSS 变量，支持零代码 JSON/CSS 热切换：
- `--ba-bg-base`：主画布底色
- `--ba-bg-elevated`：浮层与卡片底色
- `--ba-bg-glass`：毛玻璃表面底色
- `--ba-border-subtle`：极淡分割线颜色
- `--ba-text-primary` / `--ba-text-secondary` / `--ba-text-muted`：三级文字明度
- `--ba-accent` / `--ba-accent-contrast`：强调色与反色文字
- `--ba-font-sans` / `--ba-font-editorial`：无衬线与杂志衬线字体栈
- `--ba-radius-card`：主容器圆角

### 3.3 L2 级：视图插槽替换插件（`SlotPluginRegistration`）
定义边界清晰的可替换视图插槽（`PluginSlotName`）：
- `nowPlaying`：沉浸播放页整体视图（官方默认内置 `builtin.vinyl-editorial` 黑胶杂志风与 `builtin.ambient-gallery` 流光画廊风）
- `lyricsRenderer`：同步歌词渲染器（官方默认内置 AMLL 景深逐字渲染器）
- `ambientBackground`：动态背景层（支持未来接入 WebGL 流体着色器）
- `desktopLyrics`：桌面悬浮歌词皮肤（预留）
- `mainShell`：主窗口外壳（进阶预留）

### 3.4 插件清单规范（`manifest.json`，预留插件商店元数据）
每个外部插件包包含标准 `manifest.json`：
```json
{
  "id": "author.plugin-name",
  "name": "示例沉浸播放页",
  "version": "1.0.0",
  "apiVersion": "1",
  "kind": "slot",
  "author": "Author",
  "description": "面向插件商店的简短描述",
  "slots": ["nowPlaying"],
  "entry": "index.js",
  "style": "style.css",
  "permissions": ["read:playback", "control:transport"]
}
```
- `apiVersion` 用于未来插件商店兼容性校验。
- `permissions` 声明最小能力集，默认不含任意文件读写或命令执行权限。

### 3.5 L3 级：故障隔离与自动降级
- 所有插槽渲染外层强制包裹 `SlotErrorBoundary`。
- 第三方插槽插件在加载、渲染或交互期间抛出异常时，自动捕获错误、展示非阻断提示并**立即降级回官方默认插槽视图**，确保应用不白屏、Rust 音频播放与 DacLock 输出不受任何影响。
- 用户可在「设置 → 外观与界面插件」中实时切换内置主题、切换活跃插槽皮肤、导入/校验本地插件清单（未来直接对接在线插件商店安装源）。

## 4. 实施边界
- `apps/desktop/src/plugins/` 承载插件契约、内置主题令牌、插槽注册表与降级边界组件。
- `apps/desktop/src/components/` 遵循仓库目录门禁（平铺文件数不超过上限），逐步清理冗余旧组件并保持单文件不超过 800 行、单行不超过 120 字符。
