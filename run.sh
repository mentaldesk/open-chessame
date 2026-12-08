#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

usage() {
	cat <<'EOF'
Usage: ./run.sh [command]

  (none)   start the app at http://localhost:5173 and open it
  games    sync and analyse your Lichess and Chess.com games
  setup    install dependencies, Maia's networks and the narrator's voices
  test     run the tests

Add your Lichess or Chess.com username on the Profile page to bring in your games.
Building opening trees needs LICHESS_TOKEN, in the environment or in a .env file next to this script:
  echo 'LICHESS_TOKEN=lip_...' > .env
EOF
}

if [[ -f .env ]]; then
	set -a
	source .env
	set +a
fi

warn_missing() {
	for bin in "$@"; do
		command -v "$bin" >/dev/null || echo "warning: '$bin' is not on the path" >&2
	done
}

setup() {
	[[ -d node_modules ]] || pnpm install
	[[ -f data/maia/maia3-5m.onnx ]] || pnpm maia
	[[ -f data/narration/kokoro.onnx ]] || pnpm narration
	warn_missing stockfish uv claude
}

case "${1:-}" in
	"")
		setup
		pnpm dev --open
		;;
	games) pnpm games ;;
	setup) pnpm install && pnpm maia && pnpm narration && warn_missing stockfish uv claude ;;
	test) pnpm test ;;
	-h | --help | help) usage ;;
	*) usage >&2; exit 1 ;;
esac
