# Contributing

What the app is, and how to install it, are in [README.md](README.md). The ideas it's built on are in
[DESIGN.md](DESIGN.md). This file covers working on it.

## Setting up

Needs Node 24, pnpm, [uv](https://docs.astral.sh/uv/) and a `stockfish` binary on the path.

```bash
pnpm install
pnpm maia                     # Maia-3, for playing games
pnpm narration                # the narrator's model and voices
pnpm dev                      # the app, at http://localhost:5173
```

`pnpm maia` converts CSSLab's Maia-3 checkpoint to ONNX in `data/maia`. uv fetches PyTorch for the
conversion (about 600 MB, once). The app itself runs the converted model with ONNX Runtime and needs
nothing else. `pnpm narration` downloads the [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) speech
model and its voices into `data/narration` (about 110 MB).

Your progress, settings and recorded narration are kept in `data/`. Set `CHESSAME_DATA` to keep them in
another folder. Choose an AI coach on the Profile page, or set `CHESSAME_AI=claude-cli` to use a signed-in
`claude` CLI.

Before you push, run the checks CI runs on every pull request:

```bash
pnpm check
pnpm test
pnpm build
```

The tests that need Maia are skipped if you haven't run `pnpm maia`.

## Desktop app

`pnpm desktop` opens the app in its own window. It keeps your progress in your user folder (on macOS,
`~/Library/Application Support/Open Chessame`) rather than in `data/`.

To package it for this computer, with Maia and the narrator set up as above:

```bash
pnpm engines                  # Stockfish, into engines/
pnpm desktop:dist             # the installer, into dist/
```

A macOS package needs Xcode 26 or later, for the icon.

## Commits and pull requests

A PR can be merged once CI's `test` check passes. PRs are squash-merged, the only merge the repo allows:
each becomes one commit on `main`, with the PR title as its subject and the PR body as its message. To
bring `main` into a PR branch, merge it rather than rebasing.

PR titles follow [Conventional Commits](https://www.conventionalcommits.org):
`type(scope): summary`, with the summary in plain words, such as
`fix(course): play Bg2 before the 1.c4 lesson mentions the bishop on g2`. Commits on the branch
don't need to.

| Type | For |
|---|---|
| `feat` | Something new a player can do or see |
| `fix` | Something that was wrong for a player, in the app or the course |
| `perf` | Faster or lighter, with no change in behaviour |
| `refactor`, `test`, `build`, `ci`, `docs`, `chore` | Changes players don't see |

The scope is optional: `desktop`, `course` or `pipeline` where it helps. A breaking change
adds `!` after the type, `feat!:`. For this app, breaking means a player has to act or loses
something: progress that doesn't carry over, a feature taken away, a system no longer supported.

## Changelog

[CHANGELOG.md](CHANGELOG.md) is written by hand, for players. A release's notes are its section,
followed by the install steps in `desktop/release-notes.md`. The website's
[Releases page](https://open.chessame.net/download/releases) shows every released section.

- A PR with a `feat`, `fix` or breaking change a player would notice adds a line under
  `## Unreleased`, in `### Breaking changes`, `### Features` or `### Fixes`, adding the heading if
  it isn't there. Other changes get no line.
- Say what changed for the player, in one line, not how the code changed. End it with a link to the
  PR: `([#123](https://github.com/mentaldesk/open-chessame/pull/123))`.

## Versions

Versions follow [semver](https://semver.org). Before 1.0, a breaking change or a feature bumps the
minor version (0.1.0 → 0.2.0) and a release of only fixes bumps the patch (0.1.0 → 0.1.1). From 1.0,
breaking changes bump the major version.

To release, run the Prepare release workflow:

```bash
gh workflow run prepare-release.yml
```

It works out the version from the headings under `## Unreleased`, by the rules above, and opens a draft
PR that sets it in `package.json` and renames the section to the version and date,
`## 0.2.0 (2026-12-04)`. To choose the version yourself, such as for 1.0, add `-f version=1.0.0`.
Mark the PR ready for review to run its checks. Merging it starts the Release workflow, which builds the
app on macOS, Windows and Linux, tags the commit and publishes the release.

## Licences

The code is under the [AGPL-3.0](LICENSE), and the course and artwork under
[their own terms](LICENSE-COURSE-AND-ARTWORK.md), which also let the code be distributed with them.

You keep the copyright in what you contribute. The **Contribution terms** paragraph in the
[pull request template](.github/PULL_REQUEST_TEMPLATE.md) also lets Mental Desk Limited, which owns the
project, use it under any terms, such as in an app store or on a server. A PR from outside Mental Desk is
merged only with that paragraph in its body, which puts it in the commit message too.
`gh pr create --body` skips the template, so add the paragraph yourself. An AI agent adds it only when the
person it works for has agreed to it.

Maia-3 is CSSLab's, and its licence doesn't say it may be combined with our course and artwork. So it stays
a separate program:
`pipeline/maia.py`, `src/lib/server/maia-worker.ts` and `src/lib/server/maia3.ts` convert and run it and
import nothing else from the app, and the app talks to it only through the worker, from
`src/lib/server/maia.ts`.

Anything new that ships in the app gets a line in `desktop/licenses/THIRD-PARTY-NOTICES.md`.

## Course

The openings are defined in `src/lib/server/openings.ts`, and the course is checked in under `course/`,
one JSON row per line for each table: positions, moves, text cards, spoken beats, why-question options and
where the engine's captures finish. The app and the pipelines load a file into `data/chessame.db` when it
has changed, and `tree`, `explain`, `beats` and `why-options` write the files again when they finish, so
their changes show up in `git diff`.

```bash
pnpm tree --opening italian      # build the tree
pnpm explain --opening italian   # write and fact-check an explanation for every move
pnpm beats --max-level 2         # write spoken beats for the coach's board, or check the ones written
pnpm beats --recheck --max-level 99  # rewrite checked beats that name a piece the board hasn't shown yet
pnpm why-options --opening italian  # write and check the wrong answers for drill why-questions
pnpm games                       # sync and analyse your Lichess and Chess.com games
```

The scripts that write text use a signed-in `claude` CLI. `pnpm tree` needs a
[Lichess API token](https://lichess.org/account/oauth/token) with no scopes: the Lichess opening explorer,
which it asks what club players play, refuses requests without one. Set `LICHESS_TOKEN` in the environment,
or put a line `LICHESS_TOKEN=...` in a `.env` file read by `./run.sh`.

## Artwork

The paintings in `static/theme/` are made locally on an Apple Silicon Mac, with FLUX.2 [klein] 4B
through [mflux](https://github.com/filipstrand/mflux): 8-bit, 4 steps, 640×640, then scaled down
and saved as WebP.

Opponent portraits come from `art/paint.py`, with every opponent's prompt and seed in
`art/opponents.json`, and the campaign's guardians in `art/guardians.json`: a boss for each opening
and realm, and the creatures the mini-guardians share. Painting one again gives back the committed
file byte for byte. `uv run`
installs the script's pinned dependencies, and the first run downloads the model, about 15 GB.

To add an opponent, add its prompt to `opponents.json` and paint a few candidates into `art/out/`:

```bash
uv run art/paint.py sea-13 --seeds 1 2 3 4
```

Put the chosen seed in `opponents.json`, then paint the portrait into `static/theme/opponents/` at
320×320:

```bash
uv run art/paint.py sea-13
```

A new prompt follows the roster's: `Portrait of <who>, dark teal background.` for the sea or
`..., dark green background.` for the forest, then the same style sentences as the others, so the
portraits stay one set.

Nav icons are in `art/icons.json`. They're painted on white, and `paint.py` cuts them out and scales
them to 160 pixels: `uv run art/paint.py campaign`. The scenes, pieces and the other icons were
painted the same way, but their prompts weren't kept. When you paint more art, keep its prompts and
seeds in `art/` too.
