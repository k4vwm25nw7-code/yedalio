#!/usr/bin/env bash
# Fails if the git index (tracked + staged files) contains:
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
    files="$(git grep --cached -I -l -F -f "$values" || true)"
    if [[ -n "$files" ]]; then
      echo "Secret value (service role key / db password / access token) found in:" >&2
      echo "$files" >&2
      found=1
    fi
  else
    echo "note: no local secret values found; skipping exact-value check" >&2
  fi
  rm -f "$values"

  files="$(git grep --cached -I -l -E "$PAT_PATTERN" || true)"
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
  done < <(git grep --cached -I -o -E "$JWT_PATTERN" || true)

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

  expect() {
    local want="$1" label="$2" content="$3" got=0
    rm -rf "$tmp/repo" && mkdir "$tmp/repo"
    git -C "$tmp/repo" init -q
    printf '%s\n' "$content" >"$tmp/repo/file.txt"
    git -C "$tmp/repo" add file.txt
    (CONFIG_DIR="$tmp/config" SUPABASE_ACCESS_TOKEN='' scan "$tmp/repo") 2>/dev/null || got=1
    if [[ "$got" == "$want" ]]; then
      echo "ok   - $label"
    else
      echo "FAIL - $label (exit $got, want $want)"
      status=1
    fi
  }

  payload="$(b64url '{"iss":"supabase","role":"service_role"}')"
  expect 1 "detects an sbp_ token" "token = sb""p_0123456789abcdef0123456789abcdef01234567"
  expect 1 "detects a service_role JWT" "key = ${header}.${payload}.c2lnbmF0dXJl"
  payload="$(b64url '{"iss":"supabase","role":"anon"}')"
  expect 0 "allows an anon JWT" "key = ${header}.${payload}.c2lnbmF0dXJl"
  expect 1 "detects a known secret value" "password = $(cat "$tmp/config/db-password")"
  expect 0 "allows a clean file" "nothing to see here"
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
