# Open Chessame

A trainer for chess openings that teaches the reasons behind the moves, not just the moves.

It's a free app for macOS, Windows and Linux. 28 openings are arranged as one tree, and you can learn
each of them from both sides:

- **Learn** an opening one line at a time, with an explanation of every move for both players.
- **Drill** a line from memory, say why its moves are played, and punish the mistakes people make in it.
- **Campaign** takes you through all the openings on one path, with guardians to beat along the way.
- **Review** brings moves back just before you'd forget them.
- **Spar** against an opponent that plays an opening the way club players do, mistakes included.
- **Play** full games against Maia, an engine that plays like a human, at sixteen levels, with a coach
  to help if you want one.
- **My games** finds where your games here, on Lichess and on Chess.com left the course, and what to
  study next.

The app runs on your computer, and your progress stays there. Answers to your questions and explanations of
your own games come from an AI you choose: an agent you already use, such as Claude Code, Codex or Gemini
CLI, or a model you run yourself. Most of the app works without one.

## Install

Download it from [open.chessame.net](https://open.chessame.net/download). The builds aren't signed yet, so
your system warns you the first time you open the app. The download page says what to do.

## Get help

- The [documentation](https://open.chessame.net/docs) covers every part of the app, and the
  [tutorials](https://open.chessame.net/tutorials) show it in use.
- Report a bug or suggest something in the [issues](https://github.com/mentaldesk/open-chessame/issues).

## Run it from source

You need Node 24, [pnpm](https://pnpm.io), [uv](https://docs.astral.sh/uv/) and a `stockfish` binary on
the path. Then:

```bash
./run.sh
```

The first run downloads Maia and the narrator's voices, about 700 MB in all, and then opens the app in your
browser. `./run.sh help` lists its other commands.

## Contribute

[AGENTS.md](AGENTS.md) covers setting up, testing, pull requests and building the course.
[DESIGN.md](DESIGN.md) explains the ideas the app is built on.

## Licence

Copyright © 2026 Mental Desk Limited.

The code is licensed under the [AGPL-3.0](LICENSE). The course and artwork aren't: you may copy and
change them to run the app or contribute to it, but not distribute them otherwise. See
[their licence](LICENSE-COURSE-AND-ARTWORK.md).

The app also includes Stockfish, Maia-3 and other people's work, each under
[its own licence](desktop/licenses/THIRD-PARTY-NOTICES.md).
