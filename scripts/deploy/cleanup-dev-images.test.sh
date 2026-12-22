#!/usr/bin/env bash
# 本地测试 cleanup-dev-images.sh（fake docker；不触碰真实 Docker/服务器）。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/deploy/cleanup-dev-images.sh"
PREFIX="ghcr.io/howebai/fight-the-landlord"
TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

if [ ! -f "$SCRIPT" ]; then
  echo "❌ 缺少 $SCRIPT"
  exit 1
fi

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf '  ✅ %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  ❌ %s\n' "$1" >&2; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

make_case() {
  local name="$1"
  local dir="$TMP_ROOT/$name"
  mkdir -p "$dir/bin" "$dir/data"
  cat > "$dir/bin/docker" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
dir="$FAKE_DIR"
{
  printf 'CMD'
  for a in "$@"; do printf ' %q' "$a"; done
  printf '\n'
} >> "$dir/log"
fmt=""
case "${1:-} ${2:-}" in
  "ps --format")
    if [ "${3:-}" != "{{.Image}}" ]; then echo "unexpected ps format: ${3:-}" >&2; exit 64; fi
    if [ "${FAKE_FAIL_PS:-0}" = 1 ]; then echo "ps failed" >&2; exit 1; fi
    cat "$dir/ps.txt"
    exit 0
    ;;
  "image ls")
    if [ "${3:-}" != "--format" ]; then echo "unexpected ls args: $*" >&2; exit 64; fi
    if [ "${FAKE_FAIL_LS:-0}" = 1 ]; then echo "ls failed" >&2; exit 1; fi
    fmt="${4:-}"
    if [ "$fmt" = "{{.Tag}}" ]; then
      if [ "${FAKE_FAIL_TAGLS:-0}" = 1 ]; then echo "tag ls failed" >&2; exit 1; fi
      sort -u "$dir/tags.txt"
    elif [ "$fmt" = "{{.Repository}}:{{.Tag}} {{.CreatedAt}}" ]; then
      cat "$dir/images.tsv"
    else
      echo "unexpected ls format: $fmt" >&2
      exit 64
    fi
    exit 0
    ;;
  "image rm")
    if [ "${3:-}" = "--" ]; then ref="${4:-}"; else ref="${3:-}"; fi
    if [ -n "${FAKE_FAIL_RM_REF:-}" ] && [ "$ref" = "$FAKE_FAIL_RM_REF" ]; then
      echo "rm failed: $ref" >&2
      exit 1
    fi
    exit 0
    ;;
  "image prune")
    if [ "${FAKE_FAIL_PRUNE:-0}" = 1 ]; then echo "prune failed" >&2; exit 1; fi
    if [ "${3:-}" != "-f" ]; then echo "unexpected prune args: $*" >&2; exit 64; fi
    echo "Total reclaimed space: 1.5GB"
    exit 0
    ;;
  "system df")
    echo "TYPE TOTAL ACTIVE SIZE RECLAIMABLE"
    exit 0
    ;;
  *)
    echo "unexpected docker call: $*" >&2
    exit 99
    ;;
esac
FAKE
  chmod +x "$dir/bin/docker"
  : > "$dir/data/log"
  echo "$dir"
}

write_fixtures() {
  local dir="$1"
  local ps_content="$2"
  printf '%s' "$ps_content" > "$dir/data/ps.txt"
  cat > "$dir/data/images.tsv" <<EOF
${PREFIX}-edge:dev-1c8ae30	2026-12-23 00:29:00 +0800 CST
${PREFIX}-edge:dev-0b6c990	2026-12-21 22:31:00 +0800 CST
${PREFIX}-edge:dev-0700290	2026-12-21 21:29:00 +0800 CST
${PREFIX}-edge:dev-8d79934	2026-12-20 10:00:00 +0800 CST
${PREFIX}-api-gateway:dev-0700290	2026-12-21 21:31:00 +0800 CST
${PREFIX}-api-gateway:dev-1c8ae30	2026-12-23 00:30:00 +0800 CST
${PREFIX}-prod-edge:dev-1c8ae30	2026-12-20 09:00:00 +0800 CST
${PREFIX}-unknown-svc:dev-0700290	2026-12-19 09:00:00 +0800 CST
${PREFIX}-edge:latest	2026-12-18 09:00:00 +0800 CST
other/repo:dev-0700290	2026-12-17 09:00:00 +0800 CST
${PREFIX}-edge:dev-not-a-sha	2026-12-16 09:00:00 +0800 CST
<none>:<none>	2026-12-15 09:00:00 +0800 CST
mysql:8.0	2026-12-14 09:00:00 +0800 CST
redis:7-alpine	2026-12-14 09:00:00 +0800 CST
EOF
  cut -f1 "$dir/data/images.tsv" | sed 's/.*://' | sort -u > "$dir/data/tags.txt"
}

run_cleanup() {
  local dir="$1"; shift
  local mode="$1"; shift
  if [ "$mode" = "stdin" ]; then
    PATH="$dir/bin:$PATH" FAKE_DIR="$dir/data" bash -s -- "$@" < "$SCRIPT"
  else
    PATH="$dir/bin:$PATH" FAKE_DIR="$dir/data" bash "$SCRIPT" "$@"
  fi
}

echo "== cleanup-dev-images.sh tests =="

# A: 当前 + 上一 tag（经 bash -s -- 真实形态），删除其余本仓允许服务旧 tag
dir="$(make_case basic)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(run_cleanup "$dir" stdin dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "A 退出码 0" "[ $rc -eq 0 ]"
check "A 删除 edge 旧 tag dev-0700290" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-0700290' '$dir/data/log'"
check "A 删除 edge 旧 tag dev-8d79934" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-8d79934' '$dir/data/log'"
check "A 删除 api-gateway 旧 tag" "grep -Fq 'CMD image rm -- ${PREFIX}-api-gateway:dev-0700290' '$dir/data/log'"
check "A 保留 current" "! grep -Fq 'image rm -- ${PREFIX}-edge:dev-1c8ae30' '$dir/data/log'"
check "A 保留 prev" "! grep -Fq 'image rm -- ${PREFIX}-edge:dev-0b6c990' '$dir/data/log'"
check "A 不删近邻仓库" "! grep -Fq 'image rm -- ${PREFIX}-prod-edge:dev-1c8ae30' '$dir/data/log'"
check "A 不删未知服务" "! grep -Fq 'image rm -- ${PREFIX}-unknown-svc:dev-0700290' '$dir/data/log'"
check "A 不删 latest" "! grep -Fq 'image rm -- ${PREFIX}-edge:latest' '$dir/data/log'"
check "A 不删其它仓库" "! grep -Fq 'image rm -- other/repo:dev-0700290' '$dir/data/log'"
check "A 不删非 sha tag" "! grep -Fq 'image rm -- ${PREFIX}-edge:dev-not-a-sha' '$dir/data/log'"
check "A 不删 <none>/上游镜像" "! grep -Eq 'image rm -- (<none>:<none>|mysql:8.0|redis:7-alpine)' '$dir/data/log'"
check "A rm 不带 -f" "! grep -Eq 'CMD image rm [^\\n]*-f' '$dir/data/log'"
check "A prune 恰为 -f" "grep -Fxq 'CMD image prune -f' '$dir/data/log'"
check "A 无 prune -a" "! grep -Eq 'CMD image prune [^\\n]*-a' '$dir/data/log'"
check "A 无 volume/container/system prune" "! grep -Eq 'CMD (volume|container) prune|CMD system prune' '$dir/data/log'"
check "A 输出保留/删除摘要" "printf '%s' \"\$out\" | grep -q '保留 tag' && printf '%s' \"\$out\" | grep -q '删除'"
check "A 输出磁盘摘要" "printf '%s' \"\$out\" | grep -q 'Filesystem'"

# B: 多个 keep 参数独立传入
dir="$(make_case multi_keep)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(run_cleanup "$dir" stdin dev-1c8ae30 dev-0b6c990 dev-0700290 2>&1)"
rc=$?
set -e
check "B 退出码 0" "[ $rc -eq 0 ]"
check "B 保留两个旧 tag 参数" "! grep -Eq 'image rm -- ${PREFIX}-(edge|api-gateway):(dev-0b6c990|dev-0700290)' '$dir/data/log'"
check "B 仍删除最旧 tag" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-8d79934' '$dir/data/log'"

# C: 运行中容器 tag（未传参数）也保留
dir="$(make_case running)"
write_fixtures "$dir" "${PREFIX}-edge:dev-0b6c990
"
set +e
out="$(run_cleanup "$dir" direct dev-1c8ae30 2>&1)"
rc=$?
set -e
check "C 退出码 0" "[ $rc -eq 0 ]"
check "C 保留运行中 tag" "! grep -Eq 'image rm -- ${PREFIX}-(edge|api-gateway):dev-0b6c990' '$dir/data/log'"
check "C 删除其它旧 tag" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-0700290' '$dir/data/log'"

# D: 同 tag 重跑 ⇒ 额外保留最新创建的另一个旧 tag
dir="$(make_case same_tag)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(run_cleanup "$dir" direct dev-1c8ae30 2>&1)"
rc=$?
set -e
check "D 退出码 0" "[ $rc -eq 0 ]"
check "D 额外保留最新旧 tag dev-0b6c990" "! grep -Eq 'image rm -- ${PREFIX}-(edge|api-gateway):dev-0b6c990' '$dir/data/log'"
check "D 删除更旧 tag" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-0700290' '$dir/data/log'"
check "D 输出额外保留说明" "printf '%s' \"\$out\" | grep -q '额外保留'"

# E: 首个 rm 失败继续其余引用，最终非零
dir="$(make_case rm_fail)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(FAKE_FAIL_RM_REF="${PREFIX}-edge:dev-0700290" run_cleanup "$dir" direct dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "E rm 失败最终非零" "[ $rc -ne 0 ]"
check "E 继续删后续旧 ref" "grep -Fq 'CMD image rm -- ${PREFIX}-edge:dev-8d79934' '$dir/data/log'"
check "E 仍打印摘要" "printf '%s' \"\$out\" | grep -q '保留 tag' && printf '%s' \"\$out\" | grep -q '失败'"
check "E 仍调用 prune" "grep -Fq 'CMD image prune -f' '$dir/data/log'"

# F: docker ps 失败 ⇒ fail-closed（不 rm / 不 prune）
dir="$(make_case ps_fail)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(FAKE_FAIL_PS=1 run_cleanup "$dir" direct dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "F ps 失败非零" "[ $rc -ne 0 ]"
check "F ps 失败不删镜像" "! grep -Fq 'CMD image rm' '$dir/data/log'"
check "F ps 失败不 prune" "! grep -Fq 'CMD image prune' '$dir/data/log'"

# G: docker image ls 失败 ⇒ fail-closed
dir="$(make_case ls_fail)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(FAKE_FAIL_LS=1 run_cleanup "$dir" direct dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "G ls 失败非零" "[ $rc -ne 0 ]"
check "G ls 失败不删镜像" "! grep -Fq 'CMD image rm' '$dir/data/log'"
check "G ls 失败不 prune" "! grep -Fq 'CMD image prune' '$dir/data/log'"

# H: prune 失败 ⇒ 非零但打印摘要
dir="$(make_case prune_fail)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(FAKE_FAIL_PRUNE=1 run_cleanup "$dir" direct dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "H prune 失败非零" "[ $rc -ne 0 ]"
check "H prune 失败仍打印摘要" "printf '%s' \"\$out\" | grep -q '保留 tag' && printf '%s' \"\$out\" | grep -q 'prune'"

# H2: 清理后回读失败 ⇒ 非零且打印失败摘要
dir="$(make_case tagls_fail)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
out="$(FAKE_FAIL_TAGLS=1 run_cleanup "$dir" direct dev-1c8ae30 dev-0b6c990 2>&1)"
rc=$?
set -e
check "H2 回读失败非零" "[ $rc -ne 0 ]"
check "H2 回读失败仍打印摘要" "printf '%s' \"\$out\" | grep -q '保留 tag' && printf '%s' \"\$out\" | grep -q '失败'"

# I: 无效 current / keep 参数 fail-closed
for badval in 'latest' 'dev-*' 'dev-1c8ae30 bad' ''; do
  dir="$(make_case invalid_cur)"
  write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
  set +e
  run_cleanup "$dir" direct "$badval" >/dev/null 2>&1
  rc=$?
  set -e
  check "I 无效 current ($badval) 非零" "[ $rc -ne 0 ]"
  check "I 无效 current ($badval) 不删镜像" "! grep -Fq 'CMD image rm' '$dir/data/log'"
done
dir="$(make_case invalid_keep)"
write_fixtures "$dir" "${PREFIX}-edge:dev-1c8ae30
"
set +e
run_cleanup "$dir" direct dev-1c8ae30 'dev-*' >/dev/null 2>&1
rc=$?
set -e
check "I 无效 keep 通配符非零" "[ $rc -ne 0 ]"
check "I 无效 keep 不删镜像" "! grep -Fq 'CMD image rm' '$dir/data/log'"
set +e
run_cleanup "$dir" direct dev-1c8ae30 '' >/dev/null 2>&1
rc=$?
set -e
check "I 无效 keep 空串非零" "[ $rc -ne 0 ]"

# J: --list-services 与 compose build 服务一致
compose_services="$(awk '
  /^services:/ { in_services=1; next }
  in_services && /^[^ ]/ { in_services=0 }
  in_services && /^  [A-Za-z0-9_-]+:/ { svc=$1; sub(/:$/, "", svc) }
  in_services && svc != "" && /^    build:/ { print svc; svc="" }
' "$ROOT/docker-compose.yml" | sort -u)"
script_services="$(bash "$SCRIPT" --list-services | sort -u)"
check "J --list-services 与 compose 一致" "[ \"\$compose_services\" = \"\$script_services\" ]"

echo "== summary: PASS=$PASS FAIL=$FAIL =="
[ "$FAIL" -eq 0 ]
