# Assumptions

Decisions about how the app behaves, and why. Those still to review may change.

## Still to review

1. **A mistake is a move that loses 0.7 pawns or more and also loses material.** "Loses
   material" means the engine's line after it ends at least a pawn worse than the engine's
   line after the best move. A plain half-pawn threshold marked 45 ordinary Italian moves
   as mistakes, such as castling on move four, so the material test was added. Moves that
   lose 1.5 pawns or more are blunders whatever happens to material. So a mistake may lose
   nothing itself and only miss a win; its facts then give the best move's line and how much
   more material it ends with.
2. **The main line runs ten half-moves past the opening's defining moves; side lines stop
   sooner the rarer they are, but never before five.** Running every line to ten gave over
   1,100 moves for the London alone. Sizes now: Italian 440 moves, London 363, Queen's
   Gambit 485, Caro-Kann 117, not counting punishment lines.
3. **A punishment line stops once material is won and the next two moves do not change the
   count**, with a limit of ten half-moves. If no material is won it shows six.
4. **The Caro-Kann is the first Black opening**, as a common, solid reply to 1. e4. The
   King's Indian tree is small (78 moves) because club games thin out quickly in it.
5. **Play levels 1 to 3 are not calibrated ratings.** Levels 4 to 12 are the Maia networks
   for 1100 to 1900. Levels 1 to 3 are Maia 1100 drawing its move from its guesses instead
   of always playing its first choice, which makes it slip more.
6. **Games are scored roughly as Lichess does it:** a move that gives away 5, 10 or
   15 points of winning chance is an inaccuracy, mistake or blunder. Engine depth is 12.
7. **Unfinished games are kept** and can be continued from the Play page. Resigning counts
   as a loss.
8. **Mastery bars count each side's sound moves and the first move of each punishment.**
   The other side's mistakes are not counted as something to master.
9. **Explanations were kept for moves that were already in the tree**, except 15 whose
   kind changed between sound and mistake.
10. **"Play on against Maia" after a sparring game is not saved as a game.** Only games
    started from the Play page are.

11. **Openings stay separate courses, joined into one tree by the moves that define them.**
    A course stops where another opening starts and links to it. They aren't merged into
    one stored tree, because levels and main lines are judged per opening.
12. **Mastery is now per move, not per opening and move.** Existing progress was merged:
    earliest seen date, the latest review card, sparring counts added.
13. **The Anti-Sicilians are four courses under the Sicilian:** Alapin, Smith-Morra,
    Grand Prix and Closed Sicilian. The London has a second course for 1... Nf6.
14. **A course move goes into Review when a game shows you did not know it:** you played a
    known mistake, left the course with a move costing 0.3 pawns or more, or did not play
    the punishing move after an opponent's mistake. Each slip is queued once.
15. **The suggested next lesson** is the opening you reach most in your games that still
    has unseen moves, on the colour you played it.
16. **The "what went wrong" table is a rough sort** by whether the engine's reply to your
    move was a capture, check or mate. It is not a diagnosis of the tactic.
17. **A game counts towards an opening when it reaches any position of that opening's course**, at
    or after the opening's starting position, whatever the move order.
18. **Game colours fade below five games**, so one result does not look like a pattern. A drawn game
    counts as half a win. The "≠" mark needs three games on each side and a gap of 40 points.
19. **A slip's verdict comes from two engine lines at depth 12:** the line after the move and the
    line the engine preferred. It says "loses material" when the mover ends at least a pawn down and
    at least a pawn worse than the preferred line, with like-for-like trades left out. Otherwise it
    says what was missed, or that the cost was positional.
20. **Explanations of your slips are written by Sonnet from those facts.** Only your mistakes and blunders get one.
21. **Trying a position again counts as solved when your move is within five points of winning
    chance of the engine's best.** A position then comes round again on the same spaced schedule as course moves: sooner if
    you needed more than one try, later each time you get it right first go.
22. **Narration uses Kokoro's built-in voices for now** (George, Emma, Michael, Heart, Sarah),
    because the model is small and quick. A voice of our own would need a cloning model and a
    reference clip; that is not built.
23. **Only your own mistakes and blunders in game review are narrated automatically**, after you
    have stayed on the move for about a second. It reads the full written explanation, about 40
    seconds; "Hear it" on other slips reads the one-line verdict. Each is narrated once per visit to
    the app, and moving to another move stops it.
24. **Narration is off by default, and the setting and voice are kept in the browser**, not the
    database.
25. **A slip's explanation is four to six beats of under 90 words in all**, each with the line the
    board is on, how far along it, and any arrows or highlighted squares. Arrows are dropped when the
    piece is not there or cannot reach the square; a move the writer names that is not in the line
    leaves the board where it was. Green arrows are your pieces, red your opponent's.
26. **Lesson beats are converted from the checked written explanation by Sonnet**, three to six beats
    of under 80 words, not written afresh by Opus. What the board shows is checked mechanically; the
    sentences rely on the explanation they were converted from. A sound move has one line to step
    through (the move and the engine's continuation); a mistake also has the move that was better.
27. **In Learn, each new move is read aloud once while you walk through a line**, when narration is
    on. Explore, Review and Spar only narrate when you press "Show me".
28. **Each of your mistakes and blunders is given one theme from a fixed list of fifteen** (undefended
    piece, fork, pin, ignored threat, advantage let slip and so on), chosen by Sonnet from the verdict,
    the explanation and the engine's lines. Only the main cause is counted, and the label is not
    checked a second time.
29. **"Walk me through it" starts at the first move of the line you have not seen** and uses each
    move's existing beats. For a sound move it speaks only the beats about the move itself and leaves
    the look ahead to the last move, since the walk reaches those moves anyway; a mistake keeps all its
    beats and its punishment moves are then played without comment. It sits beside the step-by-step
    walk, not in place of it, and does not mark anything as seen.
30. **Audio for a lesson line is prepared ahead when narration is on**, and when a walk starts,
    one move after another. Nothing else is prepared in advance.
31. **The coach's beats get a second check by Opus, and Sonnet rewrites them up to twice while a
    sentence is wrong.** "Wrong" means a learner would be taught something false about the position;
    looser wording is left alone. What is still wrong after two rewrites is kept and flagged in the
    Show me panel. A sample of 45 before this existed found a wrong sentence in 7 of 30 lessons and
    10 of 15 game explanations; a Sonnet checker caught only half of those, which is why Opus checks.
32. **Where a line of moves stops in the middle of an exchange, the facts also give the material after
    the captures finish.** Stockfish at depth 14 continues from the end of the line until material has
    not changed for two moves, not counting checks, at most twelve moves on, and the writer and the
    checker are told to judge by that count. Before this a fork trick that wins the piece back was
    reported as losing a piece. Before checks were left out, a check that sets up a capture ended the
    exchange, so the Italian's 5...h6 was reported as leaving Black a bishop up.
33. **The openings map is a radial tree above the list, not a replacement for it.** Every opening
    with nothing below it sits on the outer ring; circle size is its number of moves, the ring is
    mastery over both sides together, and the middle is coloured by your games on both sides together.
    Selecting a circle opens that opening; there is no zoom into a branch yet.
34. **A drill covers your own course moves past the opening's defining moves.** It asks you to play
    each one, then asks why for up to three of them, those not yet Understood first, and asks you to
    punish a known mistake wherever the course has one in place of your move. A move you miss comes
    back once at the end of the drill. Playing a move counts as a review; a right why or punishment
    marks the move Understood. Drills come back only when you ask for one, not on a schedule.
35. **"What if I skip it?" uses only the mistakes already in the course.** The alternative was a
    natural-looking quiet move found by the engine; the course's own mistakes are known to tempt club
    players and already have a fact-checked punishment, but they cover only about a quarter of course
    positions. A punishing move counts if it is the course's or within three points of winning chance of
    the engine's best at depth 14.
36. **Why-questions are multiple choice with three wrong answers written by Opus and checked by
    Sonnet.** They must be wrong about the reasoning but right about the board. Rejected ones are
    replaced up to twice. If fewer than two pass, the question is left out of the drill. They are
    written the first time a drill needs them, or ahead of time with `pnpm why-options`. There are no
    typed answers, in drills or in Learn: grading them was too ambiguous to be fair.
37. **Reaching a position counts any move order.** A move is noted when it leaves the course or is a
    mistake the course warns about, unless the course's own line plays it. Every course move you play
    for your side counts as a review, marked hard if you took a move back.
38. **The coach's hint is chosen by the engine, not written by Claude.** Stockfish's best line, what the
    opponent would play if it were their move, and Maia's likeliest moves decide which kind of problem it
    names (a threat, a piece hanging, material to win, a move that only looks natural), from a fixed set
    of sentences. Claude (Sonnet) writes the idea and the move's explanation from the same facts when you
    ask for them, and Opus checks them, with one rewrite.
39. **New games start at the On request coaching level** unless Profile says otherwise. It adds only a Help
    button, so a game goes as before until you press it.
40. **"Natural moves" are Maia's three likeliest at the rating of the opponent you chose**, since the app
    does not know your own rating.
41. **The coach offers help once you have spent "Offer help after" on a move**, counted from when it
    became your move, or half that when a natural move would be a blunder. After a yes, the next step is
    offered after the same wait again; "No thanks" stops offers until your next move.
42. **Blunder call-outs use game review's marks**: a move that gives away 15 points of winning chance at
    depth 12. Your own blunder comes with "Take it back", which also undoes Maia's reply and counts as a
    take-back for that move.
43. **General advice is a fixed list of principles for each phase of the game**: one falls due when a phase
    starts, then another every eight of your moves, and waits for a position where nothing is at stake.
    A principle that recommends a kind of move (castling, developing, the centre, a rook to an open file, the
    king forward, a passed pawn, a trade when ahead) is given only when such a move is legal and within
    5 points of winning chance of the engine's best; otherwise the next one that is sound is given, or
    none. It is the opening until move 12, unless both sides have
    developed their minor pieces and moved their kings; the endgame once the pieces other than pawns and
    kings are worth 26 pawns or less, or 32 without queens.
44. **Move commentary speaks only when there is something concrete to say**: a threat made by the piece the
    opponent just moved, either side leaving the course, or a mistake the course knows. Quiet moves get no
    comment, so commentary never needs Claude.
45. **A danger warning comes when at least half the weight of Maia's three likeliest moves goes on moves
    that give away 10 points of winning chance or more.** It is left out when a comment has just named the
    threat. Like a hint, it counts as help for your next move.
46. **In Spar the coach leads you to the course's move, not the engine's.** When the two differ, the hint
    leaves out what only the engine's move does (win material, mate, the only good move) and keeps what
    any move must answer (check, a threat, a piece hanging, a recapture). Spar remembers its own coaching
    level, starting from the Profile default. Your own off-course moves are handled by Spar's take-back
    panel as before, so the coach calls out only the opponent's moves until you play on against Maia.
47. **Help counts against mastery, for games played here.** After a hint,
    a danger warning or a take-back, a course move adds one to Sparred (once per game) instead of counting
    as Proven; after the idea or the move it counts for neither. Spar's own take-back, after you leave the
    course, still keeps that move from counting as Sparred, because Spar then tells you the course's move.
48. **My games syncs on its own when you open it and the last sync was more than 24 hours ago.** Saving a
    new username makes a sync due straight away. A sync where either site fails does not count, so the
    next visit tries again.
49. **Later syncs fetch only what's new.** Lichess sends games started since the newest one stored; a
    Lichess game still being played holds that point back, so it comes in once it ends. From Chess.com
    the latest two monthly archives are fetched again, because a finished game can take a day to reach
    its archive.
50. **Changing or removing a username keeps the games already brought in.** Nothing proves a username is
    yours, which does not matter on your own machine.
51. **A Lichess token saved by an earlier version is deleted.** Only `pnpm tree` needs a token now, and it
    reads `LICHESS_TOKEN`.
52. **Chess.com games are named from the same table of named openings as games played here**, because
    Chess.com gives only a link to its own opening page. Daily games count as correspondence.
53. **A local model's explanations and coach notes are not fact-checked.** One model serves every task, so
    it would be its own critic. On qwen3.6:35b that critic missed real errors, flagged correct sentences,
    sometimes wrote until it was cut off, and made a game-review explanation take two minutes. It still
    checks the wrong answers it writes for Why drills, where it rightly rejects ones that misstate the board.
54. **An agent's writing and checking tiers default to its models named `sonnet` and `opus`** when it
    offers them, as Claude Code does, and otherwise to the agent's own default.
55. **Readiness counts a move once it is Recalled or better.** Seen and Understood don't show you can
    play the move from memory, so they don't count. The other side's replies are weighted by their
    share of club games, and replies without statistics, in punishment lines, share equally. One sound
    move of yours at each turn is enough, so learning your own alternatives adds nothing. A line that
    leads into another opening carries on into that opening's course, so the Queen's Gambit is only as
    ready as your Slav in the games that go 3... c6.
56. **A line is passed by a drill with every question right first time.** A pass is kept for the line
    and the side it was drilled as, and isn't lost by a later drill. It changes no move's mastery, since
    the drill's answers already do. The campaign will count a passed line as Grown.
57. **A campaign line is grown when the position it ends at has a pass for that opening and side.** The
    lines are Learn's, and about one in six reaches the same position as another line by a different move
    order, so one pass grows both. **Learn it** and **Drill it** carry the line's moves, because in about a
    quarter of lines the course's stored path to the end is a different move order from the line.
    **Drill this line** in Learn now does the same.
58. **Lines through one of your own mistakes come last in their level and on the route, weighted by how often
    club players make the mistake.** Counting only the opponent's moves, as planned, gave them 100% of
    games, since the punishing replies have no statistics, so they always came first.
59. **The campaign is one fixed route, worked out from the start.** It's the order you'd grow every line
    in by always growing the next one, so there's exactly one Next: the first line on the route not grown.
    The route moves on to an opening's neighbours on the map once it clears its first two levels, or its
    only level, and an opening comes out of the fog when the route reaches its first line. Lines grown
    elsewhere are skipped when the route reaches them, and find their own opening.
60. **The route skips a line that ends where an earlier one does**, since one drill grows both. The World
    Tree highlights Next only in its own opening. The panel still offers each opening's own next line.
61. **The starting opening is asked for once per realm and can't be changed from the page.** The
    suggestion is the opening of that colour most club games reach, the Italian as White and the
    Sicilian as Black, rather than one from your games, which a new player doesn't have.
62. **"What if I skip it?" asks only about mistakes you've seen in Learn.** Learn marks every move of a
    lesson as seen, the mistake and its punishment included. Before this, the campaign's first line in
    an opening could ask about the mistake taught by the next line, and a wrong answer stopped it
    growing.
63. **A mini-guardian's game starts after your last choice of sound move on the way to its mistake.** Of the 908
    mistakes, 765 can only be reached through a move of yours that has a sound alternative in the same level, so from
    move 1 you could play around most of them. The game keeps to the lines of the guardian's level and ends where
    they do, and the coach's suggested move keeps to them too.
64. **A guardian is beaten by a game that reaches the end of its line with no slip, no take-back and no idea or move
    shown by the coach**, having played and punished its mistake. A hint or a danger warning is fine, as it is for
    Sparred. A game in which you played around its mistake isn't a win. A win against a guardian that's still asleep,
    reached by its link, doesn't count.
65. **A boss steers for one of the opening's mistakes, picked at random from those it can still reach**, and picks
    another if you play around it. Its game starts from move 1 and uses every level.
66. **Mini-guardians are named from first names that suit the opening and twelve creatures for each realm**, such as
    Lucia the Octopus. Each opening has enough first names, from 14 up to 158 for the King's Gambit, that no two of
    its guardians on one side share one, and none shares its boss's. The name comes from a hash of the mistake, so it
    stays the same unless the course gains or loses mistakes in that opening. The 24 creatures each have one
    portrait, which the mini-guardians share. The 56 bosses are named and painted one by one.
67. **"Nothing near it on the map" means the climb up the map finds no opening still in the fog.** Then the openings
    its lines transpose into come next, if any are still in the fog, and otherwise the first ones down each branch,
    as before. An opening transposes into another when their courses share a position after their defining moves.
    Only the English is affected today, as the other openings' transpositions are all nearer on the map.
68. **A guardian's fight is a Spar game like any other**: it's added to your Spar record, and your moves in it count
    towards Sparred as usual.
69. **Guardian wins are kept for each opening and side**, like line passes. A mistake that two openings share
    through a transposition has a guardian in each.
70. **A line wilts only for the moves its drill asks you to play**: your sound moves after the opening's defining
    moves. A due defining move, such as 1... c6 in the Caro-Kann, wilts nothing, though Review still offers it.
71. **A wilting branch is drawn from the line's first due move to its leaf.** The part before that move stays brown
    and thorns stay red, so a move due near the trunk wilts most of a tree and one near a leaf only the tip.
72. **The campaign's panel tends every wilting line at once**, an opening's panel that opening's, and a leaf on the
    World Tree its own line. A tending session takes up to 40 cards like any Review, each move once, in the order of
    the lines rather than the longest overdue first.
73. **The map marks an opening with wilting lines by a badge counting them, and leaves its readiness ring alone.** A
    move that's due still counts as Recalled until you miss it.

74. **At each of your turns the campaign teaches one move: the one that punishes the opponent's mistake, or else the
    course's main move.** Every move the opponent might play stays, so each realm still answers all of them. Your other
    sound moves stay in Learn and Explore, and a guardian still lies in wait after them, since you can play them in
    Spar. Where a mistake has two punishing moves, the campaign teaches the one at the lower level, then the one more
    games play. Knowing just the moves the campaign teaches makes every opening 100% ready on both sides. The Sea goes
    from 5,609 lines and 587 guardians to 1,260 and 190, and the Forest from 5,602 and 321 to 1,135 and 86.
75. **Learn's play-back has you play every one of your moves in a punishment, not just the first.** In 287 of the
    course's 932 punishment lines the first move wins no material by itself, and a guardian's fight already asks for
    the whole line. The later moves get no card of their own: a miss anywhere in the punishment counts against its first
    move. As in a drill (35), a punishing move counts if it's within three points of winning chance of the engine's best
    at depth 14, and the line goes on with the course's move. Spar still takes only the course's move.
76. **The campaign's Next is one step, and a line you've already learned is drilled before any tending.** A line is
    learned once you've seen every one of its moves, in Learn or anywhere else. Its step is then Drill it, with Look again
    beside it, and the panel says how your last drill of it went. Otherwise wilting lines are tended before the route's
    next line or guardian, as before (72), so tending never comes between learning a line and drilling it.
77. **Learn, Drill, tending and guardian fights opened from the campaign stay in it.** Their links carry `campaign`: the
    top bar keeps Campaign lit and the realm's background, a header names the opening and level and leads back to the
    map, and each one ends with the campaign's next step. Learn goes straight on to drilling its line, and a drill that
    doesn't pass offers Drill again. Opened from Openings, they're as before.
78. **A drill says as soon as a miss means it can't pass the line**, and offers to start it again. Before, it carried on
    to the end and only then said so.
79. **A signed-in machine syncs when the app starts, after each game, drill, Spar game and Reach this position, and every 10 minutes.**
    A sync that fails tries again after 30 seconds, then waits twice as long each time, up to the usual 10 minutes. It
    never interrupts play. A sync asked for while one is running runs once more after it.
80. **Signing in sends everything on the machine and pulls everything on the account**, even when it's the same account
    as before. The account may be another player's, and the server's epoch is the same for every player, so nothing the
    machine knew of the server can be trusted.
81. **My games takes the Lichess account signed in with, after the first sync, unless a Lichess username is set by then.**
    Waiting for the sync means a username set on another machine wins over the account.
82. **Signing out when the server can't be reached signs the machine out anyway.** Its device token stays valid on the
    server until it's signed out from another machine's Profile page.

## Settled

- Opus writes explanations and Sonnet fact-checks them, with up to two rewrites. Ones
  still flagged are kept and marked in the app.
- A move's level is 1 plus, for every variant move on the way to it, that variant's
  popularity rank among its siblings.
- One database for all openings. Explanations are shared when the same move occurs in two
  openings.
- Mastery is tracked per move and shows the highest rung reached.
- "Ask why" answers from stored facts, plus a fresh Stockfish line for any legal move named
  in the question.
- The first sync from Lichess or Chess.com takes the latest 500 standard games.
- Maia's weights are downloaded by `pnpm maia`, not committed.
- An opening is studied from both sides, with a mastery bar for each.
