#!/usr/bin/env bash
set -euo pipefail

SCRIPT_PATH="${BASH_SOURCE[0]}"
while [[ -L "$SCRIPT_PATH" ]]; do
  SCRIPT_BASE_DIR="$(cd -P "$(dirname "$SCRIPT_PATH")" >/dev/null 2>&1 && pwd)"
  SCRIPT_PATH="$(readlink "$SCRIPT_PATH")"

  if [[ "$SCRIPT_PATH" != /* ]]; then
    SCRIPT_PATH="${SCRIPT_BASE_DIR}/${SCRIPT_PATH}"
  fi
done
SCRIPT_DIR="$(cd -P "$(dirname "$SCRIPT_PATH")" >/dev/null 2>&1 && pwd)"

# shellcheck source=bin/lib/modified-files.sh
source "$SCRIPT_DIR/lib/modified-files.sh"
# shellcheck source=bin/lib/shellcheck-resolve.sh
source "$SCRIPT_DIR/lib/shellcheck-resolve.sh"

PROJECT_ROOT="$(detect_project_root)"
readonly PROJECT_ROOT
readonly TS_PROJECT_DIR="${TS_PROJECT_DIR:-$PROJECT_ROOT}"
readonly DOCS_PROJECT_DIR="${DOCS_PROJECT_DIR:-$PROJECT_ROOT}"
# golangci-lint must run inside a Go module, and the repo root is not one. The example plugin
# under examples/plugins is a separate TinyGo module that this tooling does not cover.
readonly GO_PROJECT_DIR="${GO_PROJECT_DIR:-$PROJECT_ROOT/packages/praxrr-parser}"

print_skip() {
  local section_name="$1"
  local reason="$2"
  echo "=== ${section_name} ==="
  echo "Skipping: ${reason}"
}

print_info() {
  echo "[INFO] $*"
}

scope_noun() {
  case "${1:-all}" in
    staged) printf 'staged\n' ;;
    unstaged) printf 'unstaged\n' ;;
    *) printf 'modified\n' ;;
  esac
}

require_command() {
  local command_name="$1"

  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing required command: ${command_name}" >&2
    return 1
  fi
}

relativize_paths() {
  local base_dir="${1%/}"
  shift

  local path_value
  for path_value in "$@"; do
    if [[ "$path_value" == "$base_dir/"* ]]; then
      printf '%s\n' "${path_value#"$base_dir"/}"
    elif [[ "$path_value" == "$base_dir" ]]; then
      printf '.\n'
    fi
  done
}

path_prefix_for() {
  local target_dir="$1"
  local prefix

  prefix="$(path_relative_to_root "$PROJECT_ROOT" "$target_dir" || true)"
  if [[ -n "$prefix" ]]; then
    printf '%s/\n' "$prefix"
  else
    printf '\n'
  fi
}

project_has_paths() {
  local base_dir="$1"
  shift

  local prefix
  prefix="$(path_prefix_for "$base_dir")"

  local first_path=''
  first_path="$(list_repo_paths "$prefix" "$@" | head -n 1 || true)"
  [[ -n "$first_path" ]]
}

directory_has_suffixes() {
  local target_dir="$1"
  shift

  local suffix
  for suffix in "$@"; do
    if find "$target_dir" -type f ! -path '*/.git/*' -name "*${suffix}" -print -quit | grep -q .; then
      return 0
    fi
  done

  return 1
}

detect_docs_project() {
  local target_dir="$DOCS_PROJECT_DIR"

  [[ -f "$target_dir/.markdownlint.json" ]] ||
    [[ -f "$target_dir/.markdownlint.jsonc" ]] ||
    [[ -f "$target_dir/.markdownlint.yaml" ]] ||
    [[ -f "$target_dir/.markdownlint.yml" ]] ||
    [[ -f "$target_dir/.prettierrc" ]] ||
    [[ -f "$target_dir/.prettierrc.json" ]] ||
    [[ -f "$target_dir/.prettierrc.yml" ]] ||
    [[ -f "$target_dir/.prettierrc.yaml" ]] ||
    directory_has_suffixes "$target_dir" ".md" ".mdx" ".yaml" ".yml" ||
    (docs_track_uses_json_files "$target_dir" && directory_has_suffixes "$target_dir" ".json" ".jsonc")
}

detect_ts_project() {
  local target_dir="${1:-$TS_PROJECT_DIR}"

  compgen -G "$target_dir/tsconfig*.json" >/dev/null ||
    directory_has_suffixes "$target_dir" ".ts" ".tsx" ".mts" ".cts" ".js" ".jsx" ".mjs" ".cjs" ".svelte"
}

detect_go_project() {
  local target_dir="$GO_PROJECT_DIR"

  [[ -f "$target_dir/go.mod" ]] ||
    directory_has_suffixes "$target_dir" ".go"
}

docs_track_uses_json_files() {
  local target_dir="${1:-$DOCS_PROJECT_DIR}"

  # JSON belongs to the TS track only when that track can run (it needs package.json).
  ! detect_ts_project "$target_dir" || [[ ! -f "$TS_PROJECT_DIR/package.json" ]]
}

docs_track_label() {
  local target_dir="${1:-$DOCS_PROJECT_DIR}"

  if docs_track_uses_json_files "$target_dir"; then
    printf 'Docs/JSON/YAML\n'
  else
    printf 'Docs\n'
  fi
}

docs_owned_suffixes() {
  local target_dir="${1:-$DOCS_PROJECT_DIR}"

  printf '%s\n' ".md" ".mdx" ".yaml" ".yml"
  if docs_track_uses_json_files "$target_dir"; then
    printf '%s\n' ".json" ".jsonc"
  fi
}

detect_shell_project() {
  local target_dir="${1:-$PROJECT_ROOT}"

  directory_has_suffixes "$target_dir" ".sh"
}

ts_owned_suffixes() {
  printf '%s\n' ".ts" ".tsx" ".js" ".jsx" ".mjs" ".cjs" ".mts" ".cts" ".svelte" ".css" ".json" ".jsonc"
}

# Suffixes ESLint lints (eslint.config.js); the rest of ts_owned_suffixes is Prettier-only.
ts_eslint_suffixes() {
  printf '%s\n' ".ts" ".tsx" ".js" ".jsx" ".mjs" ".cjs" ".mts" ".cts" ".svelte"
}

# Resolve a repo-pinned Node tool from node_modules/.bin. No npx fallback: npx would
# download an unpinned copy without the repo's Prettier/ESLint plugins and rewrite files
# with the wrong rules.
resolve_ts_tool() {
  local tool_name="$1"
  local tool_path="$TS_PROJECT_DIR/node_modules/.bin/$tool_name"

  if [[ ! -x "$tool_path" ]]; then
    echo "Missing ${tool_path}. Run 'deno install --node-modules-dir' first." >&2
    return 1
  fi

  printf '%s\n' "$tool_path"
}

# Collect the TS-track files for a git scope (or the whole repo when scope is empty),
# relative to TS_PROJECT_DIR, into the arrays named by $2 (Prettier) and $3 (ESLint).
collect_ts_files() {
  local git_scope="$1"
  local -n _prettier_ref="$2"
  local -n _eslint_ref="$3"

  local ts_prefix
  ts_prefix="$(path_prefix_for "$TS_PROJECT_DIR")"
  local -a ts_suffixes=()
  mapfile -t ts_suffixes < <(ts_owned_suffixes)

  local -a ts_files=()
  if [[ -n "$git_scope" ]]; then
    mapfile -t ts_files < <(list_modified_repo_paths "$git_scope" "$ts_prefix" "${ts_suffixes[@]}")
  else
    mapfile -t ts_files < <(list_repo_paths "$ts_prefix" "${ts_suffixes[@]}")
  fi

  _prettier_ref=()
  _eslint_ref=()
  (( ${#ts_files[@]} == 0 )) && return 0

  mapfile -t _prettier_ref < <(relativize_paths "$TS_PROJECT_DIR" "${ts_files[@]}")

  local -a eslint_suffixes=()
  mapfile -t eslint_suffixes < <(ts_eslint_suffixes)
  local ts_file suffix
  for ts_file in "${_prettier_ref[@]}"; do
    for suffix in "${eslint_suffixes[@]}"; do
      if [[ "$ts_file" == *"$suffix" ]]; then
        _eslint_ref+=("$ts_file")
        break
      fi
    done
  done
}

# Prettier + ESLint over the TS track, matching `deno task lint` / `deno task format`.
# mode: check (lint), fix (lint --fix), or format (Prettier only).
run_ts_track() {
  local mode="$1"
  local git_scope="$2"
  local exit_code=0

  if [[ ! -f "$TS_PROJECT_DIR/package.json" ]]; then
    print_skip "TypeScript/JavaScript" "no package.json found in ${TS_PROJECT_DIR}"
    return 0
  fi

  local -a prettier_files=()
  local -a eslint_files=()
  collect_ts_files "$git_scope" prettier_files eslint_files

  if (( ${#prettier_files[@]} == 0 )); then
    echo "=== TypeScript/JavaScript ==="
    if [[ -n "$git_scope" ]]; then
      echo "No $(scope_noun "$git_scope") TypeScript/JavaScript/Svelte/JSON/CSS files."
    else
      echo "No TypeScript/JavaScript/Svelte/JSON/CSS files found."
    fi
    return 0
  fi

  local prettier_bin
  prettier_bin="$(resolve_ts_tool prettier)" || return 1

  # Prettier honours .prettierignore and skips ignored explicit paths on its own.
  local prettier_mode='--check'
  [[ "$mode" != check ]] && prettier_mode='--write'
  echo "=== TypeScript/JavaScript: prettier ==="
  (cd "$TS_PROJECT_DIR" && "$prettier_bin" "$prettier_mode" --ignore-unknown "${prettier_files[@]}") || exit_code=1

  # `format` mirrors `deno task format` (Prettier only); lint fixes go through `lint --fix`.
  if [[ "$mode" != format ]] && (( ${#eslint_files[@]} > 0 )); then
    local eslint_bin
    eslint_bin="$(resolve_ts_tool eslint)" || return 1
    local -a eslint_args=(--no-warn-ignored)
    [[ "$mode" != check ]] && eslint_args+=(--fix)
    echo "=== TypeScript/JavaScript: eslint ==="
    (cd "$TS_PROJECT_DIR" && "$eslint_bin" "${eslint_args[@]}" "${eslint_files[@]}") || exit_code=1
  fi

  return "$exit_code"
}

run_ts_lint() {
  local fix="$1"
  local git_scope="$2"

  if (( fix )); then
    run_ts_track fix "$git_scope"
  else
    run_ts_track check "$git_scope"
  fi
}

run_ts_format() {
  run_ts_track format "$1"
}

run_shell_lint() {
  local git_scope="$1"

  if ! resolve_shellcheck_bin; then
    return 1
  fi

  local -a shell_files=()
  if [[ -n "$git_scope" ]]; then
    mapfile -t shell_files < <(list_modified_repo_paths "$git_scope" "" ".sh")
    if (( ${#shell_files[@]} == 0 )); then
      echo "=== Shell ==="
      echo "No $(scope_noun "$git_scope") shell scripts."
      return 0
    fi
  else
    mapfile -t shell_files < <(list_repo_paths "" ".sh")
    if (( ${#shell_files[@]} == 0 )); then
      echo "=== Shell ==="
      echo "No shell scripts found."
      return 0
    fi
  fi

  echo "=== Shell: shellcheck ==="
  "$SHELLCHECK_BIN" --severity=warning "${shell_files[@]}"
}

run_go_lint() {
  local fix="$1"
  local git_scope="$2"

  if ! detect_go_project; then
    print_skip "Go" "no Go files or module found in ${GO_PROJECT_DIR}"
    return 0
  fi

  if ! require_command golangci-lint; then
    return 1
  fi

  if [[ -n "$git_scope" ]]; then
    local go_prefix
    go_prefix="$(path_prefix_for "$GO_PROJECT_DIR")"
    local -a go_files=()
    mapfile -t go_files < <(list_modified_repo_paths "$git_scope" "$go_prefix" ".go")

    if (( ${#go_files[@]} == 0 )); then
      echo "=== Go ==="
      echo "No $(scope_noun "$git_scope") Go files."
      return 0
    fi
  fi

  echo "=== Go: golangci-lint ==="
  if (( fix )); then
    (cd "$GO_PROJECT_DIR" && golangci-lint run --fix ./...)
  else
    (cd "$GO_PROJECT_DIR" && golangci-lint run ./...)
  fi
}

run_docs_lint() {
  local fix="$1"
  local git_scope="$2"
  local exit_code=0
  local docs_label
  docs_label="$(docs_track_label "$DOCS_PROJECT_DIR")"

  if ! detect_docs_project; then
    print_skip "$docs_label" "no docs-owned files or docs config found in ${DOCS_PROJECT_DIR}"
    return 0
  fi

  if ! require_command npx; then
    return 1
  fi

  local docs_prefix
  docs_prefix="$(path_prefix_for "$DOCS_PROJECT_DIR")"
  local -a docs_suffixes=()
  mapfile -t docs_suffixes < <(docs_owned_suffixes "$DOCS_PROJECT_DIR")

  local -a docs_files=()
  if [[ -n "$git_scope" ]]; then
    mapfile -t docs_files < <(list_modified_repo_paths "$git_scope" "$docs_prefix" "${docs_suffixes[@]}")
    if (( ${#docs_files[@]} == 0 )); then
      echo "=== ${docs_label} ==="
      echo "No $(scope_noun "$git_scope") docs files."
      return 0
    fi
  else
    mapfile -t docs_files < <(list_repo_paths "$docs_prefix" "${docs_suffixes[@]}")
    if (( ${#docs_files[@]} == 0 )); then
      echo "=== ${docs_label} ==="
      echo "No docs files found."
      return 0
    fi
  fi

  local -a docs_relative_files=()
  mapfile -t docs_relative_files < <(relativize_paths "$DOCS_PROJECT_DIR" "${docs_files[@]}")

  local -a markdownlint_args=()
  if [[ -f "$DOCS_PROJECT_DIR/.markdownlintignore" ]]; then
    markdownlint_args+=(--ignore-path "$DOCS_PROJECT_DIR/.markdownlintignore")
  fi

  local markdownlint_config=''
  local markdownlint_candidate
  for markdownlint_candidate in \
    .markdownlint.json \
    .markdownlint.jsonc \
    .markdownlint.yaml \
    .markdownlint.yml
  do
    if [[ -f "$DOCS_PROJECT_DIR/$markdownlint_candidate" ]]; then
      markdownlint_config="$DOCS_PROJECT_DIR/$markdownlint_candidate"
      break
    fi
  done
  if [[ -n "$markdownlint_config" ]]; then
    markdownlint_args+=(--config "$markdownlint_config")
  fi

  local -a prettier_args=()
  if [[ -f "$DOCS_PROJECT_DIR/.prettierignore" ]]; then
    prettier_args+=(--ignore-path "$DOCS_PROJECT_DIR/.prettierignore")
  fi
  if [[ -f "$DOCS_PROJECT_DIR/.prettierrc" ]]; then
    prettier_args+=(--config "$DOCS_PROJECT_DIR/.prettierrc")
  fi

  echo "=== Markdown: markdownlint ==="
  local -a markdown_relative_files=()
  local docs_relative_file
  for docs_relative_file in "${docs_relative_files[@]}"; do
    case "$docs_relative_file" in
      *.md|*.mdx) markdown_relative_files+=("$docs_relative_file") ;;
    esac
  done

  if (( ${#markdown_relative_files[@]} == 0 )); then
    echo "No Markdown files to lint."
  elif (( fix )); then
    (cd "$DOCS_PROJECT_DIR" && npx markdownlint-cli --fix "${markdownlint_args[@]}" "${markdown_relative_files[@]}") || exit_code=1
  else
    (cd "$DOCS_PROJECT_DIR" && npx markdownlint-cli "${markdownlint_args[@]}" "${markdown_relative_files[@]}") || exit_code=1
  fi

  echo "=== Docs: prettier ==="
  if (( fix )); then
    (cd "$DOCS_PROJECT_DIR" && npx prettier --write "${docs_relative_files[@]}" "${prettier_args[@]}") || exit_code=1
  else
    (cd "$DOCS_PROJECT_DIR" && npx prettier --check "${docs_relative_files[@]}" "${prettier_args[@]}") || exit_code=1
  fi

  return "$exit_code"
}

run_docs_format() {
  local git_scope="$1"
  local docs_label
  docs_label="$(docs_track_label "$DOCS_PROJECT_DIR")"

  if ! detect_docs_project; then
    print_skip "$docs_label" "no docs-owned files or docs config found in ${DOCS_PROJECT_DIR}"
    return 0
  fi

  if ! require_command npx; then
    return 1
  fi

  local docs_prefix
  docs_prefix="$(path_prefix_for "$DOCS_PROJECT_DIR")"
  local -a docs_suffixes=()
  mapfile -t docs_suffixes < <(docs_owned_suffixes "$DOCS_PROJECT_DIR")

  local -a prettier_args=()
  if [[ -f "$DOCS_PROJECT_DIR/.prettierignore" ]]; then
    prettier_args+=(--ignore-path "$DOCS_PROJECT_DIR/.prettierignore")
  fi
  if [[ -f "$DOCS_PROJECT_DIR/.prettierrc" ]]; then
    prettier_args+=(--config "$DOCS_PROJECT_DIR/.prettierrc")
  fi

  local -a docs_files=()
  if [[ -n "$git_scope" ]]; then
    mapfile -t docs_files < <(list_modified_repo_paths "$git_scope" "$docs_prefix" "${docs_suffixes[@]}")
    if (( ${#docs_files[@]} == 0 )); then
      echo "=== ${docs_label} ==="
      echo "No $(scope_noun "$git_scope") docs files."
      return 0
    fi
  else
    mapfile -t docs_files < <(list_repo_paths "$docs_prefix" "${docs_suffixes[@]}")
    if (( ${#docs_files[@]} == 0 )); then
      echo "=== ${docs_label} ==="
      echo "No docs files found."
      return 0
    fi
  fi

  echo "=== Docs: prettier ==="
  local -a docs_relative_files=()
  mapfile -t docs_relative_files < <(relativize_paths "$DOCS_PROJECT_DIR" "${docs_files[@]}")
  (cd "$DOCS_PROJECT_DIR" && npx prettier --write "${docs_relative_files[@]}" "${prettier_args[@]}")
}

run_go_format() {
  local git_scope="$1"

  if ! detect_go_project; then
    print_skip "Go" "no Go files or module found in ${GO_PROJECT_DIR}"
    return 0
  fi

  if ! require_command gofmt; then
    return 1
  fi
  if ! require_command goimports; then
    return 1
  fi

  local go_prefix
  go_prefix="$(path_prefix_for "$GO_PROJECT_DIR")"

  local -a go_files=()
  if [[ -n "$git_scope" ]]; then
    mapfile -t go_files < <(list_modified_repo_paths "$git_scope" "$go_prefix" ".go")
    if (( ${#go_files[@]} == 0 )); then
      echo "=== Go ==="
      echo "No $(scope_noun "$git_scope") Go files."
      return 0
    fi
  else
    mapfile -t go_files < <(list_repo_paths "$go_prefix" ".go")
    if (( ${#go_files[@]} == 0 )); then
      echo "=== Go ==="
      echo "No Go files found."
      return 0
    fi
  fi

  echo "=== Go: gofmt ==="
  local -a go_relative_files=()
  mapfile -t go_relative_files < <(relativize_paths "$GO_PROJECT_DIR" "${go_files[@]}")
  (cd "$GO_PROJECT_DIR" && gofmt -w "${go_relative_files[@]}")

  echo "=== Go: goimports ==="
  (cd "$GO_PROJECT_DIR" && goimports -w "${go_relative_files[@]}")
}

style_usage() {
  cat <<'EOF'
Usage: style.sh <command> [options]

Commands:
  lint     Run linters for the current project root
  format   Format files for the current project root

Git scope flags (mutually exclusive; accepted by lint and format):
  --modified   All modified files: staged + unstaged + untracked
  --staged     Only files staged in the git index
  --unstaged   Only unstaged working-tree changes + untracked files

Examples:
  style.sh lint --fix --ts
  style.sh format --modified --go
  style.sh lint --staged --shell --docs
  style.sh format --unstaged --docs
EOF
}

lint_usage() {
  cat <<'EOF'
Usage: style.sh lint [--fix] [--modified|--staged|--unstaged] [--ts] [--docs] [--go] [--shell] [--all]

Environment overrides:
  PROJECT_ROOT       Explicit project root. Defaults to the git root for $PWD.
  TS_PROJECT_DIR     Directory with package.json and node_modules for prettier/eslint runs.
                     Defaults to PROJECT_ROOT.
  DOCS_PROJECT_DIR   Directory for markdownlint and prettier runs. Defaults to PROJECT_ROOT.
  GO_PROJECT_DIR     Directory for go.mod and Go source files. Defaults to PROJECT_ROOT/packages/praxrr-parser.

Options:
  --fix       Apply auto-fixes where supported
  --modified  Limit file-based linting to all modified files (staged + unstaged + untracked)
  --staged    Limit file-based linting to files staged in the git index
  --unstaged  Limit file-based linting to unstaged working-tree changes + untracked files
  --ts        TypeScript / JavaScript / Svelte / JSON / CSS only (prettier + eslint;
              type checking is `deno task check`)
  --docs      Docs only (Markdown/YAML; JSON/JSONC when no TS/JS track is detected)
  --go        Go only (golangci-lint)
  --shell     Shell scripts only (shellcheck)
  --all       All supported lint checks (default)

--modified, --staged, and --unstaged are mutually exclusive.
EOF
}

format_usage() {
  cat <<'EOF'
Usage: style.sh format [--modified|--staged|--unstaged] [--ts] [--docs] [--go] [--all]

Environment overrides:
  PROJECT_ROOT       Explicit project root. Defaults to the git root for $PWD.
  TS_PROJECT_DIR     Directory with package.json and node_modules for prettier/eslint runs.
                     Defaults to PROJECT_ROOT.
  DOCS_PROJECT_DIR   Directory for prettier runs. Defaults to PROJECT_ROOT.
  GO_PROJECT_DIR     Directory for go.mod and Go source files. Defaults to PROJECT_ROOT/packages/praxrr-parser.

Options:
  --modified  Limit file-based formatting to all modified files (staged + unstaged + untracked)
  --staged    Limit file-based formatting to files staged in the git index
  --unstaged  Limit file-based formatting to unstaged working-tree changes + untracked files
  --ts        TypeScript / JavaScript / Svelte / JSON / CSS only (prettier --write)
  --docs      Docs only (Markdown/YAML; JSON/JSONC when no TS/JS track is detected)
  --go        Go only (gofmt + goimports)
  --all       All supported formatters (default)

--modified, --staged, and --unstaged are mutually exclusive.
EOF
}

_set_git_scope_or_die() {
  local -n _scope_ref="$1"
  local new_scope="$2"
  local usage_fn="$3"

  if [[ -n "$_scope_ref" ]]; then
    echo "Cannot combine --modified, --staged, and --unstaged (already set to '${_scope_ref}')." >&2
    "$usage_fn" >&2
    exit 1
  fi
  _scope_ref="$new_scope"
}

run_lint_command() {
  local fix=0
  local git_scope=""
  local run_ts=0
  local run_docs=0
  local run_go=0
  local run_shell=0
  local exit_code=0

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --fix) fix=1; shift ;;
      --modified) _set_git_scope_or_die git_scope all lint_usage; shift ;;
      --staged) _set_git_scope_or_die git_scope staged lint_usage; shift ;;
      --unstaged) _set_git_scope_or_die git_scope unstaged lint_usage; shift ;;
      --ts) run_ts=1; shift ;;
      --docs) run_docs=1; shift ;;
      --go) run_go=1; shift ;;
      --shell) run_shell=1; shift ;;
      --all) run_ts=1; run_docs=1; run_go=1; run_shell=1; shift ;;
      --help|-h) lint_usage; exit 0 ;;
      *) echo "Unknown arg for lint: $1" >&2; lint_usage >&2; exit 1 ;;
    esac
  done

  if (( !run_ts && !run_docs && !run_go && !run_shell )); then
    run_ts=1
    run_docs=1
    run_go=1
    run_shell=1
  fi

  if (( run_ts )); then
    run_ts_lint "$fix" "$git_scope" || exit_code=1
  fi
  if (( run_docs )); then
    run_docs_lint "$fix" "$git_scope" || exit_code=1
  fi
  if (( run_go )); then
    run_go_lint "$fix" "$git_scope" || exit_code=1
  fi
  if (( run_shell )); then
    run_shell_lint "$git_scope" || exit_code=1
  fi

  exit "$exit_code"
}

run_format_command() {
  local git_scope=""
  local run_ts=0
  local run_docs=0
  local run_go=0
  local exit_code=0

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --modified) _set_git_scope_or_die git_scope all format_usage; shift ;;
      --staged) _set_git_scope_or_die git_scope staged format_usage; shift ;;
      --unstaged) _set_git_scope_or_die git_scope unstaged format_usage; shift ;;
      --ts) run_ts=1; shift ;;
      --docs) run_docs=1; shift ;;
      --go) run_go=1; shift ;;
      --all) run_ts=1; run_docs=1; run_go=1; shift ;;
      --help|-h) format_usage; exit 0 ;;
      *) echo "Unknown arg for format: $1" >&2; format_usage >&2; exit 1 ;;
    esac
  done

  if (( !run_ts && !run_docs && !run_go )); then
    run_ts=1
    run_docs=1
    run_go=1
  fi

  if (( run_ts )); then
    run_ts_format "$git_scope" || exit_code=1
  fi
  if (( run_docs )); then
    run_docs_format "$git_scope" || exit_code=1
  fi
  if (( run_go )); then
    run_go_format "$git_scope" || exit_code=1
  fi

  if (( exit_code == 0 )); then
    echo "All formatting complete."
  fi
  exit "$exit_code"
}

main() {
  if (( $# == 0 )); then
    style_usage
    exit 1
  fi

  local command="$1"
  shift

  case "$command" in
    lint)
      run_lint_command "$@"
      ;;
    format)
      run_format_command "$@"
      ;;
    --help|-h|help)
      style_usage
      ;;
    *)
      echo "Unknown command: $command" >&2
      style_usage >&2
      exit 1
      ;;
  esac
}

main "$@"
