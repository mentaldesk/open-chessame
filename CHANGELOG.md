# Changelog

## Unreleased

## 0.11.0 (2026-12-11)

### Features

- Sign in with Lichess on the Profile page to keep your progress the same on every computer you use Open Chessame on ([#19](https://github.com/mentaldesk/open-chessame/pull/19))

## 0.10.0 (2026-12-08)

### Features

- Open Chessame is open source: anyone can read, change and share the code, under the AGPL-3.0, and Help → About links to it

### Fixes

- The coach no longer misses an obvious threat now and then on a busy computer, such as a piece left hanging

## 0.9.2 (2026-12-06)

### Fixes

- The course only calls a move a mistake when it really loses material: 6...Bb4+ in the Italian and 37 other moves are now taught as playable alternatives, and 33 moves that do lose material, such as ...Ba5 in the King's Gambit, are now mistakes to punish

## 0.9.1 (2026-12-06)

### Fixes

- Drill Why? questions about a later position spell out the moves that lead there, instead of asking about pieces the board doesn't show

## 0.9.0 (2026-12-04)

### Features

- The campaign's Next says whether its line is new to you or learned and waiting for its drill, with one button for what to do; Learn, Drill, tending and guardian fights opened from it stay in the campaign and end with its next step
- A drill tells you as soon as a miss means it can't pass the line, and lets you start again

## 0.8.0 (2026-12-03)

### Features

- When your opponent makes a mistake in a Learn line, you play back the whole punishment yourself, not just its first move, and any move about as strong as the course's counts

### Fixes

- Without an AI coach, a drill leaves out the Why? questions it has no answers for, so you can pass it and grow the line in the campaign

## 0.7.0 (2026-12-03)

### Breaking changes

- Why-questions are multiple choice only: Learn no longer asks you to type why a move is played, and a drill leaves out a why-question it can't offer answers for instead of asking you to type one

### Features

- Lines in the campaign wilt when their moves are due for review: the campaign shows them on the map and the opening's tree, offers to tend them before your next line, and links to Review with just those moves
- Campaign takes Study's place in the top bar, with a treasure map you can make out against the dark bar; the campaign's Next is your next lesson, and My games → Deviations lists the course moves your games showed you didn't know
- At each of your turns the campaign teaches one move, the course's main move or the one that punishes a mistake, while still teaching an answer to every move your opponent might play, so there are about a fifth as many lines to grow

### Fixes

- The Italian Game's question about letting Black take the knight after 8. O-O now explains how White wins the piece back
- Learn's why-question shows the position after the move it asks about, rather than the end of the line

## 0.6.0 (2026-12-03)

### Features

- Guardians in the campaign: each mistake your opponent can make in an opening has a guardian that plays it on purpose in a Spar game, and a level clears once you've grown its lines and beaten its guardians; beat an opening's boss to put it in bloom, and the English now moves on to the openings it transposes into

## 0.5.0 (2026-12-02)

### Features

- The Openings page shows how ready you are for each opening as White and as Black: the share of club games reaching it in which you can play every move you need from memory, to the end of the course
- A drill with every question right first time passes its line, and Explore shows when you first passed each line
- Campaign, in the top bar, starts you with one opening as White or as Black and always offers the most common line you can't play yet; passing a line's drill grows it, and openings come out of the fog as the campaign reaches them

### Fixes

- **Drill this line** at the end of a Learn lesson drills the moves in the order the lesson taught them, where a line can be reached by more than one move order
- A drill asks "What if I skip it?" only about mistakes you've seen in Learn, so it no longer tests a lesson you haven't had yet

## 0.4.0 (2026-11-29)

### Features

- Help has an About item that shows which version of Open Chessame you have and when it was released

### Fixes

- On Windows, the AI coach works again — it was failing to explain every move because the temporary folder it made for each request couldn't be deleted
- Game review and the coach in Play no longer say a recapture misses the chance to win the piece it takes back; they say what it loses afterwards, in games already reviewed too
- In "Show me", the board no longer jumps back to the start of a lesson while the coach is still talking, which happened in 25 lessons
- At Talks you through, the coach no longer calls a move a threat when it wins nothing by force, as it did with Kxf7 and Qf6 in the Fried Liver, and a threat that takes a move to win something names the capture too
- The Italian now teaches 6...d6 after 6. Be3 as a playable alternative instead of a mistake, as the Petrov and Vienna already did, and the Alekhine teaches how to punish 4...h6 like the other courses

## 0.3.0 (2026-11-28)

### Features

- Play has sixteen levels, from Maia 400 to Maia 1900, with nine new opponents, and at every level Maia makes the mistakes players of that rating make instead of always playing its first choice
- Playing on against Maia after a Spar game goes down to a 400 rating

### Fixes

- In "Show me", the coach no longer talks about a piece on a square before the board has moved it there, which happened in 13 lessons
- Explanations of how to punish a mistake follow the captures through to the end, instead of stopping mid-trade or leaving the side that erred ahead, and a mistake that loses nothing itself now says what it misses

## 0.2.0 (2026-11-28)

### Features

- A Closed Sicilian course for White: 2. Nc3 and 3. g3, with the Bg2, d3, Be3 and f4 setup
- A Help menu, in the app's top bar and the desktop menu bar, opens the documentation and tutorials on the website
- The app tells you when a newer version is out, with a link to download it

### Fixes

- Side lines no longer stop on the opponent's move: each one shows how to answer it
- In the English Opening's 1.c4 lesson, "Show me" now plays Bg2 before the coach mentions the bishop on g2
- "Open it", where one course hands over to another, now shows the new course instead of keeping the old one until the page reloads
- Try again keeps a good answer on the board, so you can see it next to the explanation
- Try again no longer says a good answer is "within 1 points" of the engine's choice
- Review offers "Show me" on a card's explanation, as Explore, Learn and Spar do
- The Review badge counts down as you answer cards, and counts cards that fall due while the app is open
- Taking back a move in Play also clears the coach's warnings about the positions it took away, so the same warning no longer shows twice
- Opening names are spelled "Defence" and "Centre" everywhere, instead of the American spelling in some headings and game lists

## 0.1.0 (2026-11-27)

The first release, as a desktop app for macOS, Windows and Linux.

### Features

- 27 openings arranged as one tree, each learnable from both sides, with a fact-checked explanation for every move
- Explore, Learn, Review, Spar and Drill, with mastery tracked per move from Seen to Proven
- Full games against Maia at twelve levels, from the first move or from an opening
- My games: games played here and games from Lichess and Chess.com, analysed to find where they left the course, the mistakes played and missed, and what to study next
- Game review, with a verdict on every slip, the line that punishes it, and your own mistakes to try again
- A spoken coach that explains moves on its own board, and coaching at three levels while you play
- The AI coach can be an agent you already use, over the Agent Client Protocol, or a local model
- Stockfish, lc0, Maia's networks and the narration voice bundled in the app
