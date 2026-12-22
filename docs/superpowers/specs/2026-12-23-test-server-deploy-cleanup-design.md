# 测试服部署自动清理旧镜像（HostDiskSpaceLow）

- 日期：2026-12-23
- 状态：已实现并部署测试服验证（`dev-8e9d15d`；见文末与台账）
- 基线：`dev` @ `914027d`
- 关联：`scripts/deploy/deploy-dev.sh`、`scripts/deploy/deploy.sh`、`scripts/deploy/rollback.sh`、`docs/design.md` §15.4、`docs/ops/first-deploy.md` §7.3、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`

## 1. 背景与问题

测试服 `dev` 部署（`scripts/deploy/deploy-dev.sh` → `deploy.sh`）每次拉取 14 个 `ghcr.io/howebai/fight-the-landlord-*:dev-<sha>`
镜像（≈10GB/版），当前只在部署末尾跑 `docker image prune -f`（只删悬空镜像，不删带 tag 的旧版本），
因此服务器上累积了 17 个 `dev-*` tag（238 个镜像）：`docker system df` 实测 Images 91.6GB、
可回收 81.44GB，`/` 118G 已用 94G、可用 20G（84%），触发 `HostDiskSpaceLow`（Root 分区可用 < 20%）邮件告警。

既有规则 `docs/design.md` §15.4 / `docs/ops/first-deploy.md` §7.3 为防止「秒级回滚」退化为网络拉取，
规定服务器侧只允许 `docker image prune -f`、不得 `-af`。但测试服持续部署多版后旧 tag 成为绝对主因；
需要在**测试服每次部署成功并复核通过后**主动清理旧版本镜像，同时保留回滚所需版本，并把规则同步落盘。

## 2. 目标与范围

### 做

- `scripts/deploy/deploy-dev.sh` 在部署成功且钉 IP 复核通过后，自动清理测试服上旧的
  本仓 `dev-*` 镜像 tag（仓库名严格限定为 `docker-compose.yml` 的 14 个 `build:` 服务，
  即 `${IMAGE_PREFIX}-<svc>`，`IMAGE_PREFIX` 默认 `ghcr.io/howebai/fight-the-landlord`）。
- 保留策略：**当前部署 tag + 部署前服务器上正在运行的 tag（上一个运行 tag）**，以及清理脚本运行时
  所有运行中容器使用的 tag（纵深防御）；若有效保留集不足 2 个不同 tag（同 tag 重跑/无上一运行 tag），
  额外保留**最新创建的一个旧 tag** 作为回滚版本；其余旧 `dev-*` 镜像引用删除。
- 清理脚本独立为 `scripts/deploy/cleanup-dev-images.sh`（可本地用 fake docker 测试，也可经 ssh stdin 执行）。
- 清理操作后再次执行 `docker image prune -f`（回收删除旧 tag 后产生的悬空层）；打印保留 tag、删除数量、
  失败数量、保留校验与磁盘摘要。
- 规则/文档更新：`docs/dev-process.md` §9、`docs/design.md` §15.4、`docs/ops/first-deploy.md` §7.3
  **及 §8 全局措辞**、`deploy/monitoring/prometheus/rules/ftl-alerts.yml` 的磁盘告警 runbook、
  `scripts/deploy/rollback.sh` 注释；`deploy-dev.sh` 末尾提示文案同步。

### 不做（YAGNI / 红线）

- **不改生产发布路径**：`release.yml` / `deploy.sh` 的 `docker image prune -f` 纪律（R1307/R1314）不变，
  生产仍不删带 tag 镜像、不自动删除旧版本；`-af` 在服务器侧仍是红线。
- 不清理 Docker volumes、备份目录（`/home/ubuntu/ftl-backups`）、运行中容器、上游基础镜像
  （`mysql`/`redis`/`cadvisor`/`node-exporter`）及非 `dev-*` tag。
- 不改镜像构建/推送、不改部署拓扑、不改监控告警阈值、不动 admin/配置键/游戏逻辑。
- 不清理停止容器/build cache（当前测试服 `docker system df` 显示 containers 0B、build cache 0B、
  volumes 8 个均 active；避免扩大到可能承载数据的资源）。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 作用范围 | 仅测试服 `deploy-dev.sh` 在**部署成功且钉 IP 复核通过之后**执行清理；生产 `deploy.sh`/`release.yml` 不变 |
| D2 | 保留策略 | 保留当前 tag + 部署前运行中容器的 tag（通常即上一个部署 tag），以及清理时仍在运行容器的 tag；若有效保留集不足 2 个不同 tag（同 tag 重跑/无上一运行 tag），额外保留最新创建的一个旧 tag 作为回滚版本；删除其余本仓允许服务（14 个 `build:` 服务，`${IMAGE_PREFIX}-<svc>`，默认 `IMAGE_PREFIX=ghcr.io/howebai/fight-the-landlord`，内部拼接 `-`，不写带尾随 `-` 的 ghcr 字面量以过 M9）下 `dev-*` 镜像引用。正常连续部署后测试服保留约 2 个版本（≈20GB），旧版本仍可从 GHCR 重新拉取 |
| D3 | 清理时机与失败语义 | 部署前在本地捕获运行中 tag 列表**并区分查询失败**：SSH 查询失败 ⇒ 跳过清理并打印警告（不删上一 tag）；查询成功但无运行容器 ⇒ 仅以当前 tag 调用清理脚本（脚本自动额外保留最新旧 tag，若存在）；仅当 `deploy.sh` 成功、钉 IP `/api/health` 与 `/admin/app.js` 复核通过后调用清理。清理失败**不回滚已上线版本**，打印明确警告并让 `deploy-dev.sh` 以**独立退出码 2** 退出（与部署失败退出码 1 区分）；部署失败路径不执行清理（保留旧版本供回滚） |
| D4 | 清理动作 | 逐个 `docker image rm -- <repo:tag>`（**不用 `-f`**，活跃容器使用的 tag 已在保留集；失败记录并继续其余引用，最终非零），然后 `docker image prune -f` 回收悬空层；清理后回读校验保留 tag 仍存在；输出保留 tag、删除引用数、失败数与 `df -h /`/`docker system df` 摘要 |
| D5 | 脚本边界与安全 | 独立 `cleanup-dev-images.sh` 接收 `current-tag` 与若干 keep-tag **独立参数**；严格校验 `^dev-[0-9a-f]{7,40}$`（current 非法/keep 参数非法 fail-closed）；服务仓库名限定为 14 个允许服务；不 `eval`；Bash 数组/关联数组与 `while read` here-string（不用管道子 shell 丢计数），所有 `docker ps`/`image ls`/`image rm`/`prune` 显式捕获退出码；`deploy-dev.sh` 逐个 `printf %q` 拼参数后经 `bash -s --` 传入；脚本不读取/输出凭据、不登录 GHCR、不写服务器持久文件 |
| D6 | 本地可测性 | `cleanup-dev-images.sh` 测试用 fake `docker`（PATH 前置、记录完整 argv）覆盖：当前+上一 tag、独立多 keep 参数经 `bash -s --` 真实形态、同 tag 重跑自动保留最新旧 tag、运行中容器 tag、删除旧 tag、忽略近邻仓库/未知服务/非 dev/`<none>`/上游镜像、rm 失败继续且最终非零、ps/ls 失败、prune 失败仍打印摘要、无效 current/keep tag fail-closed、`--list-services` 与 compose 14 服务一致；`deploy-dev.sh` 用 fake git/gh/ssh/curl/sha256sum 的可执行测试覆盖成功顺序（部署→复核→清理）、deploy 失败/健康复核失败不清理、清理失败警告+退出码 2、采集失败跳过清理并报错 |
| D7 | 规则/文档 | `docs/design.md` §15.4 增加「测试服例外：deploy-dev 部署成功后保留当前+上一个运行 tag 清理旧 dev 镜像；生产仍只许 `prune -f`」；`docs/ops/first-deploy.md` §7.3 **与 §8** 及 `rollback.sh` 注释更新为测试服自动清理 + 生产红线，补充盘满导致部署失败时的人工安全处置（只清更旧 dev tag、保留当前与上一运行 tag，不得 `-af`）；`docs/dev-process.md` §9 测试服部署说明自动清理；告警 runbook 更新提示测试服由 deploy-dev 自动清理、生产仍只 `prune -f`；conformance `slice-07.4-pipeline` `PREFIX_FILES` 纳入新清理脚本并跑 `--render` 验证 M9 |

## 4. 实现设计

### 4.1 `scripts/deploy/cleanup-dev-images.sh`

- 用法：`cleanup-dev-images.sh <current-tag> [keep-tag ...]`；`--list-services` 打印允许服务清单；
  环境可选 `IMAGE_PREFIX`（默认**基础前缀** `ghcr.io/howebai/fight-the-landlord`，不得在源码写带尾随 `-` 的 ghcr 字面量）。
- 允许仓库：从脚本内 14 服务名单构造 `${IMAGE_PREFIX}-<svc>` 精确匹配（测试断言与 `docker-compose.yml` 的 `build:` 服务双向一致），拒绝近邻仓库/未知服务/`<none>`。
- 步骤：
  1. `set -euo pipefail`；`CURRENT_TAG="${1:-}"` 严格校验 `^dev-[0-9a-f]{7,40}$`，其余 keep-tag 逐个校验（非法 fail-closed 非零退出）。
  2. 显式捕获 `docker ps --format '{{.Image}}'` 输出与退出码（失败 ⇒ fail-closed 退出，不删除）；解析本仓允许仓库 + 合法 tag 加入 keep 集。
  3. 把 current-tag 与命令行 keep-tag 加入 keep 集（关联数组去重）。
  4. 显式捕获 `docker image ls --format '{{.Repository}}:{{.Tag}}\t{{.CreatedAt}}'` 输出与退出码；解析允许仓库且合法 `dev-*` tag 的引用；统计每个 tag 最新创建时间。
  5. 若 keep 集中实际存在的 tag 不足 2 个且存在其它旧 tag ⇒ 额外保留最新创建的一个旧 tag，打印说明。
  6. 逐个待删引用 `docker image rm -- "$ref"`（无 `-f`，显式 `if` 捕获，失败累加但继续）；然后 `docker image prune -f`（显式捕获，失败仍打印摘要）。
  7. 回读 `docker image ls --format '{{.Tag}}'` 校验原存在的 keep tag 仍在（失败计失败）；打印 `保留 tag: ...`、`删除 N 个旧镜像引用（失败 M）`、`df -h /` 与 `docker system df` 摘要。
  8. 若删除/校验失败数 > 0 或 prune 失败 ⇒ 非零退出；否则 0。

### 4.2 `scripts/deploy/deploy-dev.sh`

- `.env.deploy.local` 读取后、调用 `deploy.sh "$TAG"` 之前：
  - 复用 deploy.sh 约定定义 `USER_="${SSH_USER:-ubuntu}"`、`TARGET`、`SSH_OPTS=(-i "$SSH_KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15)`；缺 `SSH_HOST`/`SSH_KEY` 明确报错。
  - 用 ssh 查询远端运行中容器镜像（`docker ps --format '{{.Image}}'`），解析匹配 `IMAGE_PREFIX_BASE` 基础前缀 + 允许服务命名形态 + `^dev-[0-9a-f]{7,40}$` 的 tag 列表作为 `PREV_DEV_TAGS`；**查询失败** ⇒ 记录 `capture_ok=0`，部署后**跳过清理**（打印警告，保留全部旧 tag），最终退出码 2；查询成功但无运行容器 ⇒ `PREV_DEV_TAGS` 为空，清理脚本自动额外保留最新旧 tag。
- `deploy.sh` 成功 + `/api/health` 钉 IP 复核 + `/admin/app.js` 一致性复核通过之后：
  - 组参：把 current-tag 与 `PREV_DEV_TAGS` 中每个 tag 作为**独立参数**逐个 `printf %q` 拼接，经 `ssh ... "bash -s -- <args>" < scripts/deploy/cleanup-dev-images.sh` 调用（不得整段多行 `%q` 成一个参数）；
  - 清理成功打印 `✅ ...`；失败/跳过打印 `⚠️ ...` 并记 `maintenance_rc=2`。
- 末尾提示从旧的 `docker image prune -a -f` 改为说明自动保留当前+上一个运行 tag、旧版本可从 GHCR 回拉；若 `maintenance_rc != 0` 最终以退出码 2 退出并打印「部署已成功并复核通过，但旧镜像清理未完成」。

### 4.3 测试与文档

- 新增 `scripts/deploy/cleanup-dev-images.test.sh`：fake `docker`（记录完整 argv、可配置失败）+ 用例覆盖 D6；新增/同文件可执行 `deploy-dev.sh` 测试（临时 repo + fake git/gh/ssh/curl/sha256sum + 真实 deploy-dev 脚本）覆盖成功顺序/失败路径/退出码。
- `bash -n scripts/deploy/deploy-dev.sh scripts/deploy/cleanup-dev-images.sh scripts/deploy/cleanup-dev-images.test.sh`。
- `slice-07.4-pipeline` `PREFIX_FILES` 纳入 `scripts/deploy/cleanup-dev-images.sh`；运行 conformance build + `slice-07.4-pipeline --render` 验证 M9 与 deploy-dev 闸。
- 更新文档/规则与告警 runbook；不改应用代码与既有单测。

## 5. 测试判据

- cleanup 脚本：real 形态 tag（`dev-1c8ae30`/`dev-0b6c990`/`dev-0700290`/`dev-8d79934`）：保留 current+prev，只删旧 tag 的本仓允许服务镜像；忽略近邻仓库（`fight-the-landlord-prod-*`）、未知服务、`<none>`、`latest`、上游镜像与 `other/repo:dev-*`。
- 多个 keep 参数按**独立参数**经 `bash -s -- <current> <keep1> <keep2>` 传入全部保留；空输入/无效 tag fail-closed；含空白/通配符 keep 参数非零退出且不删除。
- 同 tag 重跑（running=current 或 keep 参数仅 current）：自动保留最新创建的另一个旧 tag，不会缩成一个版本。
- 运行中容器使用非 current tag（即使未传 keep 参数）保留；`docker image rm` 参数含 `--`、不含 `-f`；`docker image prune` 参数恰为 `-f`、不含 `-a`；不调用 volume/container/system prune。
- 失败路径：首个 `rm` 失败后继续处理其余引用且最终非零；`docker ps`/`docker image ls` 失败 fail-closed 不删；`prune` 失败仍打印摘要且非零；无效 current 不调用 rm/prune；`--list-services` 与 compose 服务集合一致。
- `deploy-dev.sh` 可执行测试：成功路径顺序为部署→复核→清理，cleanup 调用含当前+独立上一 tag 参数；deploy 失败/健康复核失败不调用 cleanup；清理失败打印警告并退出码 2；采集失败跳过清理、仍部署并退出码 2。
- 文档中生产 `prune -f` 红线仍明确保留；`first-deploy.md` §7.3/§8、`design.md` §15.4、`rollback.sh`、`dev-process.md` §9、告警 runbook 统一测试服例外表述；M9 扫描包含新脚本并通过。

## 6. 错误处理与边界

- ssh 查询上一运行 tag 失败 ⇒ 打印 WARN、**跳过清理**（不删除任何旧 tag），部署继续并复核；最终退出码 2（明确提示部署已成功但清理被跳过）。
- 查询成功但无运行容器（首次部署/栈停止）⇒ 以当前 tag 调用清理；脚本在存在旧 tag 时自动额外保留最新一个，不会清空全部。
- 清理脚本删除单个引用失败（例如被停止容器引用/权限）：记录并继续其余引用，最终非零退出；`deploy-dev.sh` 以退出码 2 退出并明确提示部署已成功。
- 清理在钉 IP 复核之后，任何部署失败路径保持旧镜像完整；回滚到保留的上一 tag 仍秒级；更早 tag 可从 GHCR 重新拉取。
- 首次清理收益以实测为准（不清空全部历史，保留新当前 tag + 当前运行中的旧 tag，预期回收约 70–80GB，须部署后实测 `df -h /` 回填）。
- 盘满导致部署在 pull/up 阶段失败时自动清理不会执行；runbook 提供人工安全处置：先识别当前运行 tag + 上一个运行 tag，仅删除更旧 `dev-*` tag（脚本支持）；仍不得对生产或测试服直接 `-af`。
- 并发部署假设：测试服部署为单操作者/单流程操作；清理脚本从本地已提交工作树读取（deploy-dev 既有脏工作树提示保留；部署 tag 与清理脚本来自同一版本时最佳，建议先提交再部署）。
- 生产不变：不新增任何生产自动删除带 tag 镜像的行为。

## 7. 风险

- 误删活跃镜像：保留集包含当前 tag + 部署前运行中 tag + 清理时运行中 tag + 最少 2 个不同 tag 的下限，且 `docker image rm` 不带 `-f`；`docker ps`/`ls` 失败 fail-closed。
- 失败清理导致 `deploy-dev.sh` 非零退出：用独立退出码 2 与部署失败（1/其他）区分，并明确提示「部署已成功并复核通过，仅旧镜像清理未完成」。
- 规则冲突：旧文档「旧 tag 不能清理」需区分生产与测试服（含 §8），避免未来误把测试服清理逻辑搬到生产 `deploy.sh`。
- 只保留当前+上一个运行 tag（及同 tag 重跑时最新一个旧 tag）：若需回滚到更早 tag，需从 GHCR 重新拉取（非秒级）；测试服可接受，生产不受影响。
- 清理脚本与 compose 服务清单漂移：测试断言 `--list-services` 与 `docker-compose.yml` 的 `build:` 服务双向一致；新增服务须同步清单。

## 8. 涉及文件

- `scripts/deploy/cleanup-dev-images.sh`（新）
- `scripts/deploy/cleanup-dev-images.test.sh`（新）
- `scripts/deploy/deploy-dev.sh`
- `scripts/deploy/rollback.sh`（注释同步测试服保留语义，如需）
- `docs/design.md`、`docs/ops/first-deploy.md`、`docs/dev-process.md`
- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`（告警 runbook 文案）
- `docs/superpowers/plans/deviation-ledger.md`

## 9. 审查记录

### 2026-12-23 独立设计/计划对抗审查

结论：阻断 2 / 高 7 / 低 6，均已处置：

- **阻断-1（采集失败仍清理）**：D3/§4.2/§6 改为 SSH 采集失败则跳过清理、保留全部旧 tag，仍部署并退出码 2；清理脚本 `docker ps` 失败 fail-closed；查询成功无容器时脚本自动保留最新旧 tag。
- **阻断-2（PREV 多 tag 整段 `%q` 成一参）**：D5/§4.2 改为逐个 tag 独立 `printf %q` 参数经 `bash -s --` 传入，严格校验 `^dev-[0-9a-f]{7,40}$`，脚本关联数组精确匹配；测试覆盖多 keep/空/无效/通配符。
- **高-1（同 tag 重跑删上一版本）**：D2/§4.1 增加「有效保留集不足 2 个不同 tag 时额外保留最新创建旧 tag」并补测试。
- **高-2（pipefail 子 shell/计数/失败语义）**：§4.1 明确捕获 `docker ps`/`image ls` 退出码、here-string 遍历、`if` 捕获 rm/prune、失败累加继续、prune 失败仍打印摘要；补失败路径测试。
- **高-3（SSH 配置约定）**：§4.2 复用 deploy.sh 的 `USER_`/`TARGET`/`SSH_OPTS` 与必需变量校验，严格解析 tag 并区分采集失败/空。
- **高-4（deploy-dev 测试判别力不足）**：§4.3/D6 新增可执行 deploy-dev 测试（fake git/gh/ssh/curl/sha256sum + 真实脚本）与 cleanup 负例/参数断言/无 `-f`/无 `-a`。
- **高-5（M9/静态闸）**：改用基础前缀 `IMAGE_PREFIX` 避免尾随 `-` 字面量；`slice-07.4-pipeline` `PREFIX_FILES` 纳入清理脚本并运行 `--render`。
- **高-6（文档同步不全）**：D7/§6 纳入 `first-deploy.md` §8、`rollback.sh` 注释、告警 runbook，并移除 `prune -a -f` 文案。
- **高-7（盘满部署失败无自救）**：§6 与 runbook 增加人工安全处置（保留当前+上一运行 tag，仅清更旧 dev tag，不得 `-af`）。
- **低-1（前缀过宽）**：服务清单精确匹配 14 个 compose `build:` 服务并向 `--list-services` 测试对齐。
- **低-2（tag 校验/test 形态）**：统一 `^dev-[0-9a-f]{7,40}$`，测试用真实短 sha 形态 tag 与边界输入。
- **低-3（前缀命名）**：改用既有 `IMAGE_PREFIX` 基础前缀，脚本内部拼接服务名。
- **低-4（可观测/失败恢复）**：清理后回读校验保留 tag；runbook 补停止容器冲突处置。
- **低-5（并发/脏树）**：§6 登记单操作者假设与先提交再部署建议。
- **低-6（收益估算/退出码）**：收益改为实测回填目标；清理失败/跳过用独立退出码 2 区分部署失败。
