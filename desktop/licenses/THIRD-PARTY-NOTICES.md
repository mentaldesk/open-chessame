# Third-party software in Open Chessame

Open Chessame's code is licensed under the AGPL-3.0, in `AGPL-3.0.txt`, and each version's source is at https://github.com/mentaldesk/open-chessame/releases. Its course and artwork are under their own terms, in `course-and-artwork.md`. The desktop app also includes the separate programs, data and libraries below, each under its own licence.

The licence texts named below are in the app's `resources/licenses` folder. On macOS, that's `Open Chessame.app/Contents/Resources/licenses`.

| Component | Version | Licence | Source |
|---|---|---|---|
| Stockfish | 19 | GPL-3.0, in `GPL-3.0.txt` | https://github.com/official-stockfish/Stockfish/tree/sf_19 |
| Maia-3 5M, converted to ONNX | Hugging Face revision b6559de | AGPL-3.0, in `AGPL-3.0.txt` | https://github.com/CSSLab/maia3/tree/1e13597c42d4858b7cfd7cfdae01e297263364b2 and https://huggingface.co/UofTCSSLab/Maia3-5M/tree/b6559de2398d7140b985f28fd2c19fb5e47ddabe |
| Kokoro-82M v1.0, ONNX export | 1.0 | Apache-2.0, in `Apache-2.0.txt` and `narration.txt` | https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped |
| misaki's dictionaries, and pronunciation code ported from misaki | | Apache-2.0, in `Apache-2.0.txt` and `narration.txt` | https://github.com/hexgrad/misaki |
| Letter-to-sound rules adapted from HeadTTS | | MIT, in `narration.txt` | https://github.com/met4citizen/HeadTTS |
| ONNX Runtime (onnxruntime-node) | 1.31.1 | MIT | https://github.com/microsoft/onnxruntime |
| Lichess opening names | | CC0-1.0 | https://github.com/lichess-org/chess-openings |
| cburnett piece outlines | | BSD, in `pieces.txt` | https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces |
| chess.js | 1.4.0 | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| ts-fsrs | 6.0.0 | MIT | https://github.com/open-spaced-repetition/ts-fsrs |
| srs-kit | 1.0.0 | BSD-3-Clause | https://github.com/open-spaced-repetition/srs-kit |
| Electron and Chromium | 45.5.0 | MIT and others, in the Electron files next to the app | https://github.com/electron/electron |

The licence texts of chess.js, ts-fsrs and srs-kit ship with them in the app's `app.asar`, under `node_modules`. ONNX Runtime's notices for its own dependencies are in its `ThirdPartyNotices.txt`, at the link above.

Stockfish and Maia-3 run as separate programs. Their source code is at the links above, at the versions included here.
