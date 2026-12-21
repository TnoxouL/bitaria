# Git 提交与推送身份防串号门禁

本仓库固定归属于 GitHub 账号 `TnoxouL`，所有提交与推送必须严格使用身份 `TnoxouL <360702186+TnoxouL@users.noreply.github.com>`，严禁混入任何其他账号或邮箱。

## 启用方式

首次克隆或重置本地配置后，在仓库根目录执行：

```bash
./scripts/setup-hooks.sh
```

该脚本会将仓库本地 `core.hooksPath` 指向版本化的 `.githooks`，并将仓库级 `user.name` 与 `user.email` 固定为 `TnoxouL <360702186+TnoxouL@users.noreply.github.com>`。

## 双重拦截机制

1. **提交前检查（`.githooks/pre-commit`）**：通过 `git var GIT_AUTHOR_IDENT` 与 `git var GIT_COMMITTER_IDENT` 核验 Git 实际采用的作者与提交者身份，不匹配时立即阻断提交。
2. **推送前检查（`.githooks/pre-push`）**：核验远端 URL 必须指向 `TnoxouL/bitaria`，并逐条扫描所有待推送提交，一旦发现非 `TnoxouL` 身份的提交立即拒绝推送。
