# Copilot Instructions

The canonical project rules for every coding agent are in
[`AGENTS.md`](../AGENTS.md) at the repository root (`CLAUDE.md` includes it).
Read it before making changes. This file stays short on purpose so it cannot
drift from `AGENTS.md`.

## PR workflow essentials

- **PR titles are Conventional Commits.** The title becomes the squash-merge
  commit subject and lands in `CHANGELOG.md` verbatim, so use
  `feat|fix|docs|refactor|perf|test|build|ci|chore|style(scope): …`.
  `.github/workflows/pr-title.yml` validates it.
- **No placeholder titles.** Do not open PRs titled `[WIP]`, `[Draft]`,
  `WIP:`, `Draft:` or `Initial plan`; use GitHub's Draft PR status instead.
  `.github/workflows/pr-title-autofix.yml` strips these prefixes and converts
  the PR to draft.
- **Use the templates.** Issues use a form from `.github/ISSUE_TEMPLATE/`; PRs
  follow `.github/PULL_REQUEST_TEMPLATE.md` (pass the body with
  `--body-file`) and link `Closes #…`.
- **Verify before marking ready.** Run `deno task test`, `deno task lint` and
  `deno task check`.
