#!/usr/bin/env bash
# Print the Deno version CI must install: the tag of the Dockerfile builder stage, which is the
# only place the version is written. Fails if the tag cannot be read, or if a workflow sets up
# Deno on its own instead of through .github/actions/setup-deno.
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

# The second grep drops YAML comment lines.
if bypass="$(grep -rnE 'denoland/setup-deno|DENO_VERSION|deno-version:|denoland/deno:' "$root/.github/workflows" |
  grep -vE '^[^:]+:[0-9]+:[[:space:]]*#')"; then
  printf 'Workflows must set up Deno with ./.github/actions/setup-deno:\n%s\n' "$bypass" >&2
  exit 1
fi

version="$(sed -nE 's|^FROM denoland/deno:([0-9]+\.[0-9]+\.[0-9]+)(@sha256:[0-9a-f]{64})? AS builder$|\1|p' "$root/Dockerfile")"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Expected one 'FROM denoland/deno:X.Y.Z AS builder' line in $root/Dockerfile" >&2
  exit 1
fi

printf '%s\n' "$version"
