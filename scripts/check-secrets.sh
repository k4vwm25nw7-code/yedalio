#!/usr/bin/env bash
# Fails if tracked files contain, either in the working tree (including
# unstaged edits) or in the index (staged content), including binary files:
#   - the service role key, db password or access token values (read from
#     ~/.config/supabase-yedalio and $SUPABASE_ACCESS_TOKEN, never printed),
#   - any Supabase personal access token (sbp_...),
#   - a JWT whose payload role is service_role.
# Only file names are reported, never the matched value.
#
# Usage: scripts/check-secrets.sh            scan this repo
#        scripts/check-secrets.sh --self-test check that the scanner catches leaks
set -euo pipefail

CONFIG_DIR="${SUPABASE_CONFIG_DIR:-$HOME/.config/supabase-yedalio}"
# Built from parts so this file does not match its own pattern.
PAT_PATTERN="sb""p_[A-Za-z0-9]+"
JWT_PATTERN='eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+'

jwt_role() {
  local payload="${1#*.}"
  payload="${payload%%.*}"
  payload="$(tr '_-' '/+' <<<"$payload")"
  while (( ${#payload} % 4 )); do payload+='='; done
  base64 -d <<<"$payload" 2>/dev/null | jq -r '.role // empty' 2>/dev/null || true
}

# git grep over both the tracked working tree and the index; for -l the file
# list is deduplicated.
grep_tracked() {
  { git grep "$@" || true; git grep --cached "$@" || true; } | sort -u
}

# scan <repo dir>; prints offending files, returns 1 on a leak.
scan() {
  local repo="$1" found=0 files values
  cd "$repo"

  values="$(mktemp)"
  chmod 600 "$values"
  for name in service-role-key db-password; do
    if [[ -s "$CONFIG_DIR/$name" ]]; then
      tr -d '\r' <"$CONFIG_DIR/$name" | sed '/^[[:space:]]*$/d' >>"$values"
    fi
  done
  if [[ -n "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
    printf '%s\n' "$SUPABASE_ACCESS_TOKEN" >>"$values"
  fi
  if [[ -s "$values" ]]; then
    files="$(grep_tracked -a -l -F -f "$values")"
    if [[ -n "$files" ]]; then
      echo "Secret value (service role key / db password / access token) found in:" >&2
      echo "$files" >&2
      found=1
    fi
  else
    echo "note: no local secret values found; skipping exact-value check" >&2
  fi
  rm -f "$values"

  files="$(grep_tracked -a -l -E "$PAT_PATTERN")"
  if [[ -n "$files" ]]; then
    echo "Supabase access token (sbp_) found in:" >&2
    echo "$files" >&2
    found=1
  fi

  local line file token
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    file="${line%%:*}"
    token="${line#*:}"
    if [[ "$(jwt_role "$token")" == service_role ]]; then
      echo "service_role JWT found in: $file" >&2
      found=1
    fi
  done < <(grep_tracked -a -o -E "$JWT_PATTERN")

  return "$found"
}

self_test() {
  local status=0
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir "$tmp/config"
  printf 'fake-db-password-%s\n' "$RANDOM$RANDOM" >"$tmp/config/db-password"
  b64url() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
  local header payload
  header="$(b64url '{"alg":"HS256","typ":"JWT"}')"

  write_fixture() {
    if [[ "$binary" == binary ]]; then printf '\0'; fi
    printf '%s\n' "$1"
  }

  # expect <want exit> <label> <staged content> [worktree content] [binary]
  expect() {
    local want="$1" label="$2" content="$3" got=0 binary="${5:-}"
    rm -rf "$tmp/repo" && mkdir "$tmp/repo"
    git -C "$tmp/repo" init -q
    write_fixture "$content" >"$tmp/repo/file.txt"
    git -C "$tmp/repo" add file.txt
    if (( $# > 3 )); then write_fixture "$4" >"$tmp/repo/file.txt"; fi
    (CONFIG_DIR="$tmp/config" SUPABASE_ACCESS_TOKEN='' scan "$tmp/repo") 2>/dev/null || got=1
    if [[ "$got" == "$want" ]]; then
      echo "ok   - $label"
    else
      echo "FAIL - $label (exit $got, want $want)"
      status=1
    fi
  }

  local service_jwt="${header}.$(b64url '{"iss":"supabase","role":"service_role"}').c2lnbmF0dXJl"
  expect 1 "detects an sbp_ token" "token = sb""p_0123456789abcdef0123456789abcdef01234567"
  expect 1 "detects a service_role JWT" "key = $service_jwt"
  payload="$(b64url '{"iss":"supabase","role":"anon"}')"
  expect 0 "allows an anon JWT" "key = ${header}.${payload}.c2lnbmF0dXJl"
  expect 1 "detects a known secret value" "password = $(cat "$tmp/config/db-password")"
  expect 0 "allows a clean file" "nothing to see here"
  local pat="token = sb""p_0123456789abcdef0123456789abcdef01234567"
  expect 1 "detects a token in an unstaged edit to a tracked file" "nothing to see here" "$pat"
  expect 1 "detects a staged token that the worktree no longer has" "$pat" "nothing to see here"
  expect 1 "detects a token in a staged binary file" "$pat" "clean" binary
  expect 1 "detects a service_role JWT in a worktree binary file" "clean" "$service_jwt" binary
  expect 1 "detects a known value in a staged binary file" "$(cat "$tmp/config/db-password")" "clean" binary
  expect 0 "allows a clean binary file" "clean" "clean" binary
  return "$status"
}

if [[ "${1:-}" == --self-test ]]; then
  self_test
  exit $?
fi

repo="$(git rev-parse --show-toplevel)"
if scan "$repo"; then
  echo "check-secrets: no secrets found."
else
  echo "check-secrets: FAILED. Remove the secrets above before pushing." >&2
  exit 1
fi
