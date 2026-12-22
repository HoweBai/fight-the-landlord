#!/usr/bin/env bash
# 测试服旧 dev 镜像清理（在测试服经 `ssh ... "bash -s -- <current-tag> [keep-tag...]"` 执行）。
#
# 安全边界：
#   - 只删 `${IMAGE_PREFIX}-<svc>:dev-<sha>`（14 个 compose build 服务精确匹配 + 严格 tag 正则）；
#   - 保留 current-tag、命令行 keep-tag、运行中容器使用的 tag；有效保留集不足 2 个不同 tag 时，
#     额外保留最新创建的一个旧 tag 作为回滚版本；
#   - `docker image rm` 不带 `-f`；不碰 volumes / 备份 / 上游镜像 / 非 dev tag；
#   - `docker ps` / `docker image ls` 失败 fail-closed（不删除）；单个 rm 失败继续其余引用并最终非零；
#   - 最后只执行 `docker image prune -f`（dangling），绝不 `-a` / `-af`。
set -euo pipefail

IMAGE_PREFIX="${IMAGE_PREFIX:-ghcr.io/howebai/fight-the-landlord}"
TAG_RE='^dev-[0-9a-f]{7,40}$'

# 与 docker-compose.yml 中带 `build:` 的服务保持一致（测试会双向校验）。
SERVICES=(
  alert-relay
  alertmanager
  api-gateway
  config-service
  currency-service
  douzero
  edge
  game-service
  grafana
  payment-service
  prometheus
  robot-service
  room-service
  user-service
)

if [ "${1:-}" = "--list-services" ]; then
  printf '%s\n' "${SERVICES[@]}"
  exit 0
fi

CURRENT_TAG="${1:-}"
if [ -z "$CURRENT_TAG" ] || [[ ! "$CURRENT_TAG" =~ $TAG_RE ]]; then
  printf '❌ [cleanup-dev] current-tag 非法：%q（需要 dev-<7..40位十六进制短 sha>）\n' "$CURRENT_TAG" >&2
  exit 1
fi
shift || true

if [ -z "$IMAGE_PREFIX" ] || [[ "$IMAGE_PREFIX" == */ ]]; then
  printf '❌ [cleanup-dev] IMAGE_PREFIX 非法：%q\n' "$IMAGE_PREFIX" >&2
  exit 1
fi

declare -A ALLOWED_REPO=()
for svc in "${SERVICES[@]}"; do
  ALLOWED_REPO["${IMAGE_PREFIX}-${svc}"]=1
done

declare -A KEEP=()
declare -a KEEP_ORDER=()
add_keep() {
  local t="$1"
  if [ -z "${KEEP[$t]:-}" ]; then
    KEEP["$t"]=1
    KEEP_ORDER+=("$t")
  fi
}

add_keep "$CURRENT_TAG"
for t in "$@"; do
  if [[ ! "$t" =~ $TAG_RE ]]; then
    printf '❌ [cleanup-dev] keep-tag 非法：%q\n' "$t" >&2
    exit 1
  fi
  add_keep "$t"
done

# 运行中容器使用的 tag 一律额外保护（纵深防御）。
if ! ps_out="$(docker ps --format '{{.Image}}')"; then
  printf '❌ [cleanup-dev] docker ps 失败 —— fail-closed，不删除任何镜像\n' >&2
  exit 1
fi
while IFS= read -r img || [ -n "$img" ]; do
  [ -n "$img" ] || continue
  case "$img" in
    *:*) repo="${img%:*}"; tag="${img##*:}" ;;
    *) continue ;;
  esac
  if [ -n "${ALLOWED_REPO[$repo]:-}" ] && [[ "$tag" =~ $TAG_RE ]]; then
    add_keep "$tag"
  fi
done <<< "$ps_out"

# 镜像列表（repo:tag + CreatedAt；CreatedAt 仅用于「同 tag 重跑」时挑最新旧 tag 兜底）。
if ! images_out="$(docker image ls --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}')"; then
  printf '❌ [cleanup-dev] docker image ls 失败 —— fail-closed，不删除任何镜像\n' >&2
  exit 1
fi

declare -a IMAGE_REFS=()
declare -A TAG_NEWEST=()
while IFS= read -r line || [ -n "$line" ]; do
  [ -n "$line" ] || continue
  read -r ref created <<< "$line"
  case "$ref" in
    *:*) repo="${ref%:*}"; tag="${ref##*:}" ;;
    *) continue ;;
  esac
  [ -n "${ALLOWED_REPO[$repo]:-}" ] || continue
  [[ "$tag" =~ $TAG_RE ]] || continue
  IMAGE_REFS+=("$ref")
  prev_created="${TAG_NEWEST[$tag]:-}"
  if [ -z "$prev_created" ] || [[ "$created" > "$prev_created" ]]; then
    TAG_NEWEST["$tag"]="$created"
  fi
done <<< "$images_out"

# 正常保留 current + 上一运行 tag；若有效保留集不足 2 个不同 tag（同 tag 重跑等），
# 额外保留最新创建的旧 tag，避免把回滚版本缩成 1 个。
keep_present=0
for t in "${KEEP_ORDER[@]}"; do
  if [ -n "${TAG_NEWEST[$t]:-}" ]; then
    keep_present=$((keep_present + 1))
  fi
done
if [ "$keep_present" -lt 2 ] && [ "${#TAG_NEWEST[@]}" -gt "$keep_present" ]; then
  best_tag=""
  best_created=""
  for t in "${!TAG_NEWEST[@]}"; do
    [ -n "${KEEP[$t]:-}" ] && continue
    c="${TAG_NEWEST[$t]}"
    if [ -z "$best_tag" ] || [[ "$c" > "$best_created" ]]; then
      best_tag="$t"
      best_created="$c"
    fi
  done
  if [ -n "$best_tag" ]; then
    add_keep "$best_tag"
    printf 'ℹ️ [cleanup-dev] 保留集不足 2 个不同 tag ⇒ 额外保留最新旧 tag %s 作为回滚版本\n' "$best_tag"
  fi
fi

removed=0
kept_refs=0
failed=0
for ref in "${IMAGE_REFS[@]}"; do
  tag="${ref##*:}"
  if [ -n "${KEEP[$tag]:-}" ]; then
    kept_refs=$((kept_refs + 1))
    continue
  fi
  if docker image rm -- "$ref" >/dev/null 2>&1; then
    removed=$((removed + 1))
    printf '🧹 [cleanup-dev] removed %s\n' "$ref"
  else
    failed=$((failed + 1))
    printf '⚠️ [cleanup-dev] 删除失败：%s\n' "$ref" >&2
  fi
done

prune_rc=0
if prune_out="$(docker image prune -f 2>&1)"; then
  printf '%s\n' "$prune_out" | grep -E 'Total reclaimed space:' | tail -n 1 || true
else
  prune_rc=1
  printf '⚠️ [cleanup-dev] docker image prune -f 失败：%s\n' "$prune_out" >&2
fi

# 清理后回读：原存在的保留 tag 必须仍在。
if after_out="$(docker image ls --format '{{.Tag}}' 2>/dev/null)"; then
  for t in "${KEEP_ORDER[@]}"; do
    if [ -n "${TAG_NEWEST[$t]:-}" ] && ! printf '%s\n' "$after_out" | grep -Fxq "$t"; then
      failed=$((failed + 1))
      printf '❌ [cleanup-dev] 保留 tag 在清理后丢失：%s\n' "$t" >&2
    fi
  done
else
  failed=$((failed + 1))
  printf '❌ [cleanup-dev] 清理后回读镜像列表失败\n' >&2
fi

printf '✅ [cleanup-dev] 保留 tag: %s\n' "${KEEP_ORDER[*]}"
printf '✅ [cleanup-dev] 删除 %d 个旧镜像引用（保留 %d 个，失败 %d）\n' "$removed" "$kept_refs" "$failed"
df -h / 2>/dev/null || true
docker system df 2>/dev/null || true

if [ "$failed" -gt 0 ] || [ "$prune_rc" -ne 0 ]; then
  exit 1
fi
