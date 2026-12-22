#!/usr/bin/env bash
# deploy-dev.sh 的可执行测试（fake git/gh/ssh/curl/sha256sum；不触网、不部署）。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP_ROOT="$(mktemp -d)"
trap 'if [ "${KEEP_TMP:-0}" = 1 ]; then echo "kept $TMP_ROOT"; else rm -rf "$TMP_ROOT"; fi' EXIT

REPO="$TMP_ROOT/repo"
BIN="$TMP_ROOT/bin"
mkdir -p "$REPO/scripts/deploy" "$BIN" "$TMP_ROOT/logs"
cp "$ROOT/scripts/deploy/deploy-dev.sh" "$REPO/scripts/deploy/deploy-dev.sh"
cp "$ROOT/scripts/deploy/cleanup-dev-images.sh" "$REPO/scripts/deploy/cleanup-dev-images.sh"
cat > "$REPO/scripts/deploy/deploy.sh" <<'STUB'
#!/usr/bin/env bash
echo "deploy.sh $*" >> "$FAKE_LOG"
exit "${FAKE_DEPLOY_RC:-0}"
STUB
chmod +x "$REPO/scripts/deploy/deploy.sh"
cat > "$REPO/.env.deploy.local" <<'ENV'
SSH_HOST=example.test
SSH_USER=ubuntu
SSH_KEY=/tmp/fake_key
SITE_URL=https://example.test
ENV

cat > "$BIN/git" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
echo "git $*" >> "$FAKE_LOG"
case "${1:-}" in
  branch) echo dev ;;
  status) echo "" ;;
  rev-parse)
    if [ "${2:-}" = "--short=7" ]; then echo "1c8ae30"; exit 0; fi
    if [ "${2:-}" = "-q" ] || [ "${2:-}" = "--verify" ]; then exit 1; fi
    if [ "${2:-}" = "HEAD" ]; then echo "1c8ae30"; exit 0; fi
    exit 1
    ;;
  show) echo "admin-live-fixture" ;;
  *) exit 0 ;;
esac
FAKE
cat > "$BIN/gh" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
echo "gh $*" >> "$FAKE_LOG"
case "${1:-} ${2:-}" in
  "auth status") exit 0 ;;
  "run list") echo "12345" ;;
  "run view")
    if [[ "$*" == *"--json url"* ]]; then
      echo "https://github.com/example/actions/runs/12345"
    else
      printf 'completed\tsuccess\n'
    fi
    ;;
  *) exit 0 ;;
esac
FAKE
cat > "$BIN/ssh" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
last=""
i=0
for a in "$@"; do
  printf 'SSH_ARG %d [%s]\n' "$i" "$a" >> "$FAKE_LOG"
  i=$((i + 1))
  last="$a"
done
case "$last" in
  *"docker ps --format"*)
    if [ "${FAKE_SSH_CAPTURE_RC:-0}" != 0 ]; then exit "$FAKE_SSH_CAPTURE_RC"; fi
    printf '%s' "${FAKE_PREV_IMAGES:-}"
    exit 0
    ;;
  *"bash -s --"*)
    tmp="$(mktemp)"
    cat > "$tmp" || true
    bytes="$(wc -c < "$tmp" | tr -d ' ')"
    first="$(head -n 1 "$tmp" | tr -d '\r')"
    printf 'SSH_STDIN_BYTES %s\nSSH_STDIN_FIRST [%s]\n' "$bytes" "$first" >> "$FAKE_LOG"
    rm -f "$tmp"
    if [ "${FAKE_CLEANUP_RC:-0}" != 0 ]; then echo "cleanup failed" >&2; exit "$FAKE_CLEANUP_RC"; fi
    echo "cleanup-ok"
    exit 0
    ;;
  *) exit 1 ;;
esac
FAKE
cat > "$BIN/curl" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
echo "curl $*" >> "$FAKE_LOG"
outfile=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then outfile="$a"; fi
  prev="$a"
done
case "$*" in
  *"/api/health"*) echo "${FAKE_HEALTH_CODE:-200}" ;;
  *"/admin/app.js"*) printf 'live-admin' > "${outfile:-/dev/null}" ;;
esac
exit 0
FAKE
cat > "$BIN/sha256sum" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -eq 0 ]; then cat >/dev/null || true; fi
counter="$FAKE_LOG.sha"
n=0
[ -f "$counter" ] && n="$(cat "$counter")"
n=$((n + 1))
echo "$n" > "$counter"
if [ "${FAKE_SHA_MISMATCH:-0}" = 1 ]; then
  if [ "$n" -eq 1 ]; then echo "aaaa  -"; else echo "bbbb  -"; fi
else
  echo "deadbeef  -"
fi
FAKE
chmod +x "$BIN/git" "$BIN/gh" "$BIN/ssh" "$BIN/curl" "$BIN/sha256sum"

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf '  ✅ %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  ❌ %s\n' "$1" >&2; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

reset_fakes() {
  export FAKE_PREV_IMAGES=""
  export FAKE_SSH_CAPTURE_RC=0
  export FAKE_CLEANUP_RC=0
  export FAKE_DEPLOY_RC=0
  export FAKE_HEALTH_CODE=200
  export FAKE_SHA_MISMATCH=0
}

run_deploy_dev() {
  local name="$1"; shift
  FAKE_LOG="$TMP_ROOT/logs/$name.log"
  : > "$FAKE_LOG"
  rm -f "$FAKE_LOG.sha"
  export FAKE_LOG
  set +e
  out="$(PATH="$BIN:$PATH" bash "$REPO/scripts/deploy/deploy-dev.sh" "$@" 2>&1)"
  rc=$?
  set -e
}

echo "== deploy-dev.sh cleanup integration tests =="

# A 成功路径：采集 → deploy.sh → 复核 → cleanup（当前+独立上一 tag）
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\nghcr.io/howebai/fight-the-landlord-api-gateway:dev-0b6c990\n'
run_deploy_dev success
log="$FAKE_LOG"
check "A 退出码 0" "[ $rc -eq 0 ]"
check "A 调用 deploy.sh" "grep -Fq 'deploy.sh dev-1c8ae30' '$log'"
check "A cleanup 参数含当前与上一 tag" "grep -Fq 'SSH_ARG' '$log' && grep -Fq '[bash -s -- dev-1c8ae30 dev-0b6c990]' '$log'"
check "A cleanup stdin 送达清理脚本" "grep -Eq '^SSH_STDIN_BYTES [1-9][0-9]+$' '$log' && grep -Fq 'SSH_STDIN_FIRST [#!/usr/bin/env bash]' '$log'"
deploy_line="$(grep -nF 'deploy.sh dev-1c8ae30' "$log" | head -1 | cut -d: -f1)"
cleanup_line="$(grep -nF '[bash -s -- dev-1c8ae30 dev-0b6c990]' "$log" | head -1 | cut -d: -f1)"
check "A 顺序：部署先于清理" "[ -n \"$deploy_line\" ] && [ -n \"$cleanup_line\" ] && [ \"$deploy_line\" -lt \"$cleanup_line\" ]"
check "A 输出清理完成" "printf '%s' \"\$out\" | grep -q '旧镜像清理完成'"
check "A 输出不含 prune -a 建议" "! printf '%s' \"\$out\" | grep -q 'prune -a'"

# B deploy 失败：不调用清理，非零退出
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\n'
export FAKE_DEPLOY_RC=1
run_deploy_dev deploy_fail
log="$FAKE_LOG"
check "B deploy 失败非零" "[ $rc -ne 0 ]"
check "B 不调用 cleanup" "! grep -Fq 'cleanup-dev-images.sh' '$log' && ! grep -Fq 'SSH_STDIN_BYTES' '$log'"

# C 健康复核失败：不调用清理，非零退出
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\n'
export FAKE_HEALTH_CODE=503
run_deploy_dev health_fail
log="$FAKE_LOG"
check "C health 失败非零" "[ $rc -ne 0 ]"
check "C 不调用 cleanup" "! grep -Fq 'SSH_STDIN_BYTES' '$log' && ! grep -Fq 'bash -s --' '$log'"

# D 清理失败：部署成功但退出码 2 + 警告
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\n'
export FAKE_CLEANUP_RC=1
run_deploy_dev cleanup_fail
log="$FAKE_LOG"
check "D 清理失败退出码 2" "[ $rc -eq 2 ]"
check "D 输出清理失败警告" "printf '%s' \"\$out\" | grep -q '旧镜像清理失败'"
check "D deploy.sh 已执行" "grep -Fq 'deploy.sh dev-1c8ae30' '$log'"
check "D cleanup 曾调用" "grep -Fq 'SSH_STDIN_BYTES' '$log'"

# E 采集失败：跳过清理、仍部署、退出码 2、警告
reset_fakes
export FAKE_SSH_CAPTURE_RC=255
run_deploy_dev capture_fail
log="$FAKE_LOG"
check "E 采集失败退出码 2" "[ $rc -eq 2 ]"
check "E 采集失败仍部署" "grep -Fq 'deploy.sh dev-1c8ae30' '$log'"
check "E 采集失败不调用 cleanup" "! grep -Fq 'SSH_STDIN_BYTES' '$log' && ! grep -Fq '[bash -s --' '$log'"
check "E 输出跳过清理警告" "printf '%s' \"\$out\" | grep -q '跳过旧镜像清理'"

# F 多上一 tag：独立参数传入
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\nghcr.io/howebai/fight-the-landlord-edge:dev-0700290\nghcr.io/howebai/fight-the-landlord-prod-edge:dev-1111111\nghcr.io/howebai/fight-the-landlord-unknown:dev-2222222\n'
run_deploy_dev multi_prev
log="$FAKE_LOG"
check "F 退出码 0" "[ $rc -eq 0 ]"
multi_line="$(grep -F '[bash -s -- dev-1c8ae30' "$log" | head -1)"
check "F cleanup 参数含多个独立 tag" "[[ \"$multi_line\" == *' dev-0b6c990'* && \"$multi_line\" == *' dev-0700290'* ]]"
check "F 忽略近邻仓库/未知服务 tag" "! grep -Fq 'dev-1111111' '$log' && ! grep -Fq 'dev-2222222' '$log'"

# G 无运行容器（capture 成功但空）：仍部署、调用 cleanup 仅当前 tag（脚本兜底保留最新旧 tag）
reset_fakes
run_deploy_dev empty_prev
log="$FAKE_LOG"
check "G 退出码 0" "[ $rc -eq 0 ]"
check "G cleanup 参数仅当前 tag" "grep -Fq '[bash -s -- dev-1c8ae30]' '$log'"
check "G 输出清理完成" "printf '%s' \"\$out\" | grep -q '旧镜像清理完成'"

# H admin 静态面不一致：复核失败，不调用清理，非零退出
reset_fakes
export FAKE_PREV_IMAGES=$'ghcr.io/howebai/fight-the-landlord-edge:dev-0b6c990\n'
export FAKE_SHA_MISMATCH=1
run_deploy_dev admin_sha_mismatch
log="$FAKE_LOG"
check "H admin sha 不一致非零" "[ $rc -ne 0 ]"
check "H admin sha 不一致不清理" "! grep -Fq 'SSH_STDIN_BYTES' '$log'"

echo "== summary: PASS=$PASS FAIL=$FAIL =="
[ "$FAIL" -eq 0 ]
