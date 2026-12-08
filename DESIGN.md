# Design

The ideas Open Chessame is built on. [ASSUMPTIONS.md](ASSUMPTIONS.md) lists the smaller decisions about how
each part behaves.

## Why

Existing opening trainers ([Chessable](https://www.chessable.com), [mated.gg](https://mated.gg),
Lichess studies, [Chessstack](https://github.com/PvtTwinkle/Chessstack)) assume you already
have a repertoire and drill you on recalling it. None of them teach an opening from its
plainest form outward, explain both sides' reasoning, or treat blunders as something to study.

## What it should do

1. **Teach incrementally.** Each opening starts as the handful of moves that define it.
   Deeper lines and variants unlock as the basics are mastered.
2. **Explain every move, for both sides.** Why this move, what the usual reply is, and why
   that reply makes sense for the opponent.
3. **Quiz for recall and for understanding.** Play the right move, then show you know why.
4. **Practise variants.** "What if they play X instead of Y?" How the plan changes and what
   the best response is.
5. **Teach the blunders.** Why a tempting move is wrong and how the opponent punishes it,
   from both sides: avoiding it yourself and exploiting it when they play it.
6. **Show both sides of the opening.** The most common responses to it, so you can play it
   and play against it.
7. **Track and visualise mastery.** See at a glance which openings and branches are known,
   shaky or unexplored.
8. **Learn from real games.** Read games played on Lichess and Chess.com to find ideas already mastered,
   recurring mistakes, and the parts of the tree most worth studying next.

## The model

### Openings form one tree

Openings branch from the moves they share: the Italian Game, Ruy Lopez and Scotch Game
all grow from 1. e4 e5 2. Nf3 Nc6, and the Slav Defence is a branch of the Queen's Gambit.
Each opening has its own course, and where a course reaches the start of another opening
it hands over to that one. Mastery belongs to the move, so a move learned in one opening
counts in every opening that contains it.

Positions are keyed by position rather than by move sequence, so transpositions merge
into one node. Each move out of a position is one of:

| Kind | Meaning |
|---|---|
| **Main line** | The moves that define the opening. The trunk, and the first thing taught. |
| **Variant** | A sound alternative for either side. Unlocked after the trunk. |
| **Mistake** | A plausible move that loses material, followed by the line that wins it. |
| **Blunder** | A plausible move that loses 1.5 pawns or more, followed by the line that punishes it. |

Every move carries an explanation: the idea behind it, what it threatens or prevents, and
what it gives up.

### Mastery ladder

Mastery is tracked per position, and rolls up to branches and whole openings.

| Level | Earned by |
|---|---|
| **Seen** | Walking through the position and its explanation. |
| **Understood** | Answering a "why" question about it correctly. |
| **Recalled** | Playing the right move on spaced-repetition reviews over time. |
| **Sparred** | Reaching and handling it in practice games against a human-like engine. |
| **Proven** | Playing it correctly in a real game on Lichess or Chess.com. |

Every move belongs to White or to Black, so each opening has two bars: one for each side's
moves. An opening is only half learned until both are filled.

### Explanations are grounded, checked and cached

Language models invent pieces and squares when asked to explain a chess position
unaided, even when handed engine lines (see
[thinkfish](https://github.com/ronaldsuwandi/thinkfish)). So:

- The engine and the games database produce the facts first: evaluations, best lines,
  refutations, how often each move is played at each rating.
- Claude writes the explanation from those facts, given the position before and after
  the move.
- The result is checked mechanically (every move and square it mentions must be legal and
  real in that position) and stored with the position.
- Explanations are generated once per position, not on every visit. Live calls are kept
  for "ask why here" follow-up questions and for the choices in drill why-questions that weren't
  written ahead of time.

The player chooses where that AI comes from, on the Profile page: an agent they already use,
such as Claude Code, Codex or Gemini CLI, over the [Agent Client Protocol](https://agentclientprotocol.com),
or a local model through Ollama or an OpenAI-compatible server. Neither needs an API key. Without
one, everything except the written explanations, most drill why-questions and Ask why still works.

## Stack

A local web app, which Electron wraps as a desktop app.

| Part | Choice |
|---|---|
| App | [SvelteKit](https://svelte.dev) and TypeScript, run locally |
| Board | Our own Svelte component |
| Rules, positions | [chess.js](https://github.com/jhlywa/chess.js) |
| Review scheduling | [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) |
| Storage | SQLite, through Node's built-in `node:sqlite` |
| Engine | A local Stockfish binary, driven over UCI |
| Sparring partner | [Maia-3](https://github.com/CSSLab/maia3), run with ONNX Runtime |
| Explanations | An agent over ACP, or a local model; the headless Claude Code CLI for building content |

## Inspiration

Open-source projects we've taken ideas, data or engines from.

| Project | What we take from it |
|---|---|
| [Chessstack](https://github.com/PvtTwinkle/Chessstack) | The closest existing trainer. FSRS scheduling, opponent replies chosen from real game statistics, a gap finder, and "where did I leave my prep" game review. |
| [OpeningTree](https://www.openingtree.com) | Building a personal opening tree from a player's Lichess games. The basis of the game-analysis milestone. |
| [lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer) | Move statistics by rating band, master games, and per-player games by position, without hosting a games database. The hosted API needs a Lichess token. |
| [chess-openings](https://github.com/lichess-org/chess-openings) | A public-domain table of named openings with their moves. The roots of every tree. |
| [Maia](https://github.com/CSSLab/maia-chess) | An engine trained to play the move a human of a given rating would play. The sparring partner, and a way to tell which blunders are actually tempting. |
| [tintins-chess-analysis](https://github.com/Chess-analysis-mcp/tintins-chess-analysis) | Engine-first explanations: Stockfish computes the facts, then Claude explains from them through the headless CLI. Also a cross-game player profile. |
| [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant) | The mature desktop reference for Lichess import, position search over a local database and engine management. |
| [Stockfish](https://stockfishchess.org) | The engine that evaluates positions and finds refutations. |
| [Chessli2](https://github.com/pwenker/chessli2) | Turning mistakes from your own games into review cards. |

The wider list these came from is
[List of open-source chess software](https://www.reddit.com/r/chess/comments/1g7pbdk/list_of_opensource_chess_software/)
on r/chess.
