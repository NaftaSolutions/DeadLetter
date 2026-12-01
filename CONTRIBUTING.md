# Contributing to DeadLetter

Thanks for helping. Please open an issue before starting anything large so we can agree on the approach.

## Principles

These are not negotiable, because they are what the project is for:

- **Zero cloud, zero telemetry.** No remote sync, no forced logins, no analytics. Data stays on the local filesystem as human-readable files.
- **Consent first.** Any MCP or external agent integration must be opt-in and toggleable.
- **Stay light.** Keep the UI responsive; heavy work (large JSON, network, file watching) belongs in the Rust engine. Prefer native or small solutions over new dependencies.

## Setup

Prerequisites: Node 22.18+, pnpm, Rust via rustup, which picks up the pinned toolchain (plus MSVC build tools on Windows).

```sh
pnpm install
pnpm dev            # builds the engine, then launches Electron with HMR
pnpm typecheck
pnpm test           # Rust unit tests and renderer logic tests
pnpm test:e2e       # drives the real app with Playwright
```

## Code guidelines

- Keep Electron IPC type-safe: new channels go through `apps/desktop/src/shared/api.ts`, the preload `contextBridge`, and typed handlers in `src/main`.
- Write modular, testable code and avoid very large files. Pure logic belongs in plain modules with unit tests; UI behaviour gets an e2e test.
- Rust code ships with unit tests next to it (`cargo test -p engine`).
- Anything an importer or format cannot represent is reported to the user, never silently dropped.

## Pull requests

- One focused change per PR, with tests.
- CI runs the typecheck, Clippy (`cargo clippy --workspace -- -D warnings`), unit and e2e tests on Linux, Windows and macOS (Apple Silicon and Intel), summed up in the `CI passed` check, which `main` requires. Drafts and documentation-only changes skip the tests. Running `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` locally first saves a round trip.
- Commit messages: a short lowercase summary of the change.

## Change files

A release happens only when there is a change file to release. If your pull request changes something users will notice, add a Markdown file such as `.changeset/websocket-reconnect.md`:

```markdown
---
default: patch
---

# WebSocket sessions can reconnect

Optional details, shown in the changelog.
```

Use `patch` for fixes and small additions, `minor` for new features and `major` for breaking changes; while the version starts with 0, Knope raises it by less. The package name is always `default`; a file naming anything else is ignored. `knope document-change` writes the file for you if you have [Knope](https://knope.tech) installed. Refactors, tests, CI and documentation usually need no change file.

## How a release happens

1. A pull request with a change file is merged into `main`.
2. The **Release PR** workflow opens or updates a pull request from the `changeset-release/main` branch. It bumps the version, updates `CHANGELOG.md` and deletes the change files. Later changes accumulate in the same pull request. Do not push to that branch; it is overwritten.
3. To run its required checks, choose **Approve workflows to run** on that pull request. GitHub holds them back because a workflow opened it.
4. Merging it runs the **Release** workflow, which tests the merge commit, builds every installer, tags the commit and publishes the GitHub release.

Nothing is published until that merge. If a release run fails, use **Re-run failed jobs** and delete any draft release it left behind first.

## AI contributions

AI-assisted contributions are welcome, and much of this project was built with AI help. All we ask is that you understand what you submit and can talk through it if asked, and that you've run the tests yourself.

By contributing you agree that your work is released under the project's [MIT license](LICENSE).
