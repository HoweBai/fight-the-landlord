# 测试服部署自动清理旧镜像 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) for this small ops change; follow the TDD steps below.

**Goal:** 测试服每次 `deploy-dev.sh` 成功部署并复核后，保留当前部署 tag + 部署前运行 tag，自动删除其余旧 `dev-*` 镜像，防止 `HostDiskSpaceLow`。

**Architecture:** 新增可在本地用 fake docker 测试的远端清理脚本 `cleanup-dev-images.sh`；`deploy-dev.sh` 在部署前采集运行中 tag，部署与钉 IP 复核成功后经 ssh 调用清理脚本；生产 `deploy.sh`/`release.yml` 与磁盘红线不变，文档/告警 runbook 同步。

**Tech Stack:** Bash、Docker CLI、SSH；仓库 Vitest/应用代码不受影响。

**Spec:** `docs/superpowers/specs/2026-12-23-test-server-deploy-cleanup-design.md`

## Global Constraints

- 只改测试服部署脚本与规则文档；生产 `deploy.sh` 的 `docker image prune -f` 红线（R1307/R1314）不变。
- 清理只删除 `ghcr.io/howebai/fight-the-landlord-*` 下非保留的 `dev-*` tag 镜像；不动 volumes、备份、运行中容器、上游基础镜像、非 `dev-*` tag。
- 清理必须在部署成功 + 钉 IP 复核之后；部署失败不清理。
- 清理失败不掩盖部署成功，但 `deploy-dev.sh` 非零退出并输出明确警告。
- 每次改动按 CLAUDE.md 提交并带 attribution；不触碰既有未提交的 `AGENTS.md`。

## Task 1: 清理脚本 + 本地测试（TDD）

**Files:**
- Create: `scripts/deploy/cleanup-dev-images.sh`
- Create: `scripts/deploy/cleanup-dev-images.test.sh`

**Interfaces:**
- `cleanup-dev-images.sh <current-tag> [keep-tag ...]`；`--list-services` 打印 14 个允许服务；可选环境 `IMAGE_PREFIX`（默认基础前缀 `ghcr.io/howebai/fight-the-landlord`，不得写带尾随 `-` 的 ghcr 字面量）。
- 严格 tag 正则 `^dev-[0-9a-f]{7,40}$`；current/keep-tag 非法 fail-closed；只操作 `${IMAGE_PREFIX}-<svc>` 14 个允许仓库的 `dev-*` 镜像引用。
- 输出：保留 tag、删除计数、失败计数、保留校验、`df -h /` / `docker system df` 摘要；删除/校验失败或 prune 失败 ⇒ 非零退出。

- [x] **Step 1: 写失败测试** `scripts/deploy/cleanup-dev-images.test.sh`（fake `docker` 置于临时 PATH 最前，记录完整 argv、可配置失败、fixture 用真实形态 tag）：
  - A：current=`dev-1c8ae30`、prev=`dev-0b6c990`，镜像含 `dev-1c8ae30`/`dev-0b6c990`/`dev-0700290`/`dev-8d79934` + 近邻仓库 `ghcr.io/howebai/fight-the-landlord-prod-edge:dev-1c8ae30` + 未知服务 + `edge:latest` + `other/repo:dev-1c8ae30`；用 `bash -s -- dev-1c8ae30 dev-0b6c990 < cleanup-dev-images.sh` 真实形态 ⇒ 删除两个旧 tag 的允许服务 refs；`image rm` 参数含 `--`、不含 `-f`；`image prune` 参数恰为 `-f`；无 volume/container/system prune；保留项不删。
  - B：多 keep 参数（current + 两个旧 tag 独立参数）全部保留。
  - C：运行中容器 tag（`dev-0b6c990`）即使未传 keep 参数也保留。
  - D：同 tag 重跑（current + ps 仅 current）⇒ 自动保留最新创建的另一旧 tag，删更旧 tag。
  - E：首个 rm 失败 ⇒ 继续删其余旧 ref、打印摘要、最终非零；`docker ps`/`image ls` 失败 ⇒ 不调用 rm/prune 且非零；`prune` 失败仍打印摘要且非零。
  - F：无效 current（`latest`/`dev-*`/空格）或无效 keep 参数（通配符/空）⇒ 非零且不调用 rm/prune。
  - G：`--list-services` 与 `docker-compose.yml` 的 `build:` 服务双向一致。
- [x] **Step 2: 跑红** `bash scripts/deploy/cleanup-dev-images.test.sh`
  Expected: FAIL（脚本不存在）。
- [x] **Step 3: 实现 `cleanup-dev-images.sh`**
  - Bash `set -euo pipefail`；显式捕获 `docker ps`/`docker image ls` 输出与退出码；这里字符串/关联数组遍历，失败继续计数；逐个 `docker image rm -- "$ref"`；`docker image prune -f`；清理后回读校验保留 tag；保留集不足 2 个不同 tag 时按 CreatedAt 额外保留最新旧 tag；失败计数>0 或 prune 失败退出 1。
- [x] **Step 4: 跑绿** `bash scripts/deploy/cleanup-dev-images.test.sh && bash -n scripts/deploy/cleanup-dev-images.sh scripts/deploy/cleanup-dev-images.test.sh`
  Expected: PASS。
- [x] **Step 5: 提交** `feat(deploy): 新增测试服旧 dev 镜像清理脚本`（带 attribution）。

## Task 2: `deploy-dev.sh` 集成 + 可执行测试

**Files:**
- Modify: `scripts/deploy/deploy-dev.sh`
- Create/Modify: `scripts/deploy/deploy-dev-cleanup.test.sh`（或并入 `cleanup-dev-images.test.sh`）

**Interfaces:**
- Consumes `cleanup-dev-images.sh`；复用 deploy.sh SSH 约定 `USER_`/`TARGET`/`SSH_OPTS`。

- [x] **Step 1: 写失败测试** fake repo + fake git/gh/ssh/curl/sha256sum + 真实 `deploy-dev.sh`：
  - 成功路径：捕获运行 tag (`dev-0b6c990`) → deploy 调用 → 钉 IP 健康与 admin 校验 → cleanup ssh 调用参数包含 `dev-<new>` 与 `dev-0b6c990` 独立参数；退出 0。
  - deploy 失败（stub deploy.sh 非零）⇒ 不调用 cleanup，非零退出。
  - 健康复核失败（curl 503）⇒ 不调用 cleanup，非零退出。
  - 清理失败（fake ssh cleanup 返回非零）⇒ 警告包含「旧镜像清理失败」，退出码 2。
  - 采集失败（fake ssh docker ps 返回非零）⇒ deploy 仍执行、不调用 cleanup、警告、退出码 2。
- [x] **Step 2: 跑红** `bash scripts/deploy/deploy-dev-cleanup.test.sh`
  Expected: FAIL（deploy-dev 尚无清理集成）。
- [x] **Step 3: 实现 `deploy-dev.sh`**
  - source `.env.deploy.local` 后校验 SSH 变量并定义 `SSH_OPTS`/`TARGET`；部署前 SSH 采集运行中本仓允许服务 `dev-*` tag（严格正则），查询失败记录 `capture_ok=0` 并 WARN；成功时解析去重为数组 `PREV_DEV_TAGS`。
  - 钉 IP 复核 `/admin/app.js` 通过后：若 `capture_ok=1`，把 current + 每个 prev 逐个 `printf %q` 拼独立参数，`ssh "${SSH_OPTS[@]}" "$TARGET" "bash -s -- <args>" < scripts/deploy/cleanup-dev-images.sh`；成功 ✅，失败 WARN 并记 `maintenance_rc=2`；`capture_ok=0` 则跳过清理、WARN 并记 `maintenance_rc=2`。
  - 末尾文案更新（移除 `docker image prune -a -f` 建议）；`maintenance_rc` 非零时打印「部署已成功并复核通过，但旧镜像清理未完成」并 `exit 2`。
- [x] **Step 4: 验证** `bash -n scripts/deploy/deploy-dev.sh scripts/deploy/cleanup-dev-images.sh scripts/deploy/*.test.sh && bash scripts/deploy/cleanup-dev-images.test.sh && bash scripts/deploy/deploy-dev-cleanup.test.sh`
- [x] **Step 5: 提交** `feat(deploy): 测试服部署成功后自动清理旧镜像`（带 attribution）。

## Task 3: 规则/文档/告警 runbook/静态闸同步

**Files:**
- Modify: `docs/design.md` §15.4
- Modify: `docs/ops/first-deploy.md` §7.3 与 §8
- Modify: `docs/dev-process.md` §9
- Modify: `CLAUDE.md` 视需要补一行规则入口（可选，保持简洁）
- Modify: `deploy/monitoring/prometheus/rules/ftl-alerts.yml`（HostDiskSpaceLow/Critical runbook）
- Modify: `scripts/deploy/rollback.sh` 注释
- Modify: `tools/conformance/src/slices/slice-07.4-pipeline.ts`：`PREFIX_FILES` 纳入 `scripts/deploy/cleanup-dev-images.sh`
- Modify: `docs/superpowers/plans/deviation-ledger.md`

- [x] **Step 1: 更新文档规则**：生产仍只许 `docker image prune -f`（红线）；测试服 `deploy-dev.sh` 部署成功并复核后保留当前 tag + 上一个运行 tag（同 tag 重跑额外保留最新旧 tag），删除其余旧 dev 镜像；不碰 volumes/备份/运行中容器/上游镜像；清理失败/跳过以退出码 2 提示且不影响已上线版本；runbook 补盘满导致部署失败时人工安全处置。
- [x] **Step 2: 验证**：`bash -n scripts/deploy/*.sh`；`corepack pnpm -C tools/conformance build && node tools/conformance/dist/run.js slice-07.4-pipeline --render`；`node scripts/verify-monitoring.mjs`（或对应可用检查）。
- [x] **Step 3: 提交** `docs: 测试服部署清理旧镜像规则与运维文档`（带 attribution）。

## Task 4: 独立代码审查 + 全量相关验证 + 部署测试服

- [x] **Step 1:** 独立 reviewer 审查分支 diff，Critical/Important 修复并补测。
- [x] **Step 2:** 运行 cleanup/deploy-dev 测试、`bash -n`、`slice-07.4-pipeline --render`、monitoring 校验。
- [x] **Step 3:** 提交后推送 `dev`，执行 `bash scripts/deploy/deploy-dev.sh`（新 tag 构建 → 部署 → 自动清理）；实测确认测试服保留当前 tag + 上一个运行 tag，旧 dev tag 删除，磁盘可用空间回升；回填台账验证与部署记录并提交。

## 计划审查记录

### 2026-12-23 独立设计/计划对抗审查

审查结论：阻断 2 / 高 7 / 低 6；spec §9 与上方任务已逐项修订（采集失败跳过清理、独立参数传递、同 tag 重跑保留最新旧 tag、fail-closed/不丢计数、SSH 配置对齐、可执行 deploy-dev 测试、M9 前缀与静态闸、§8/rollback/runbook 同步、盘满人工处置、服务清单精确匹配、严格 tag 正则、`IMAGE_PREFIX` 命名、保留校验/退出码/并发假设/收益实测）。
