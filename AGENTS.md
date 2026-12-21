# BitAria Agent 规范

## 账号与身份隔离

本仓库固定归属于 GitHub 马甲账号 `TnoxouL`（`TnoxouL <360702186+TnoxouL@users.noreply.github.com>`）。克隆或初始化后须执行 `./scripts/setup-hooks.sh` 激活 `.githooks/` 身份门禁。

**严禁执行 `gh auth switch -u TnoxouL` 修改本机全局 `gh` 默认账号**（全局默认必须始终保持 `Akira-TL`）。所有针对本仓库的 `gh` 命令必须通过单命令注入令牌执行：优先使用 `./scripts/gh.sh <subcommand>`，或在单条命令前显式冠以 `GH_TOKEN="$(gh auth token -u TnoxouL)" gh ...`。

## Agent skills

### Issue tracker

议题与规格书通过 GitHub Issues（`TnoxouL/bitaria`，使用 `gh` 命令）追踪管理。详见 `docs/agents/issue-tracker.md`。

### Workflow roles

使用全部 10 个标准工作流角色标签名（`wayfinder`、`spec`、`ready-for-agent`、`doing`、`needs-triage`、`needs-info`、`ready-for-human`、`bug`、`enhancement`、`wontfix`）。详见 `docs/agents/triage-labels.md`。

### Domain docs

单上下文布局（`single-context`）：根目录 `CONTEXT.md` 与 `docs/adr/` 下的顺序编号架构决策记录。详见 `docs/agents/domain.md`。
