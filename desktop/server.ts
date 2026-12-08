import { fileURLToPath } from 'node:url';

// adapter-node only closes the HTTP server on SIGTERM, and open engines would keep the process alive.
process.on('SIGTERM', () => process.exit());

process.env.CHESSAME_MAIA_WORKER ??= fileURLToPath(new URL('../src/lib/server/maia-worker.ts', import.meta.url));

await import(new URL('../build/index.js', import.meta.url).href);
