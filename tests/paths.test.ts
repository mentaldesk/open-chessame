import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const paths = new URL('../src/lib/server/paths.ts', import.meta.url).href;
const ours = /^(CHESSAME_\w+|MAIA_DIR|STOCKFISH)$/;

function pathsIn(cwd: string, env: Record<string, string> = {}) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ours.test(name)));
  const script = `console.log(JSON.stringify(await import(${JSON.stringify(paths)})))`;
  const out = execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], { cwd, env: { ...inherited, ...env }, encoding: 'utf8' });
  return JSON.parse(out);
}

function withDir(run: (dir: string) => void) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'chessame-paths-')));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('a checkout keeps the player data in data/ and everything else in the folder it starts in', () => {
  withDir((repo) => {
    assert.deepEqual(pathsIn(repo), {
      resourcesReadOnly: false,
      dbFile: join(repo, 'data/chessame.db'),
      speechDir: join(repo, 'data/speech'),
      accountFile: join(repo, 'data/account.json'),
      courseDir: join(repo, 'course'),
      openingNamesDir: join(repo, 'data/chess-openings'),
      maiaDir: join(repo, 'data/maia'),
      maiaModel: join(repo, 'data/maia/maia3-5m.onnx'),
      maiaWorker: join(repo, 'src/lib/server/maia-worker.ts'),
      narrationDir: join(repo, 'data/narration'),
      stockfishBinary: 'stockfish',
    });
  });
});

test('CHESSAME_DATA and CHESSAME_RESOURCES take the paths away from the working directory', () => {
  withDir((dir) => {
    const [data, resources, elsewhere] = ['data', 'app', 'elsewhere'].map((name) => join(dir, name));
    mkdirSync(elsewhere);
    const found = pathsIn(elsewhere, { CHESSAME_DATA: data, CHESSAME_RESOURCES: resources });
    assert.equal(found.resourcesReadOnly, true);
    assert.equal(found.dbFile, join(data, 'chessame.db'));
    assert.equal(found.speechDir, join(data, 'speech'));
    assert.equal(found.accountFile, join(data, 'account.json'));
    for (const name of ['courseDir', 'openingNamesDir', 'maiaDir', 'maiaModel', 'narrationDir']) {
      assert.ok(found[name].startsWith(resources + '/'), `${name}: ${found[name]}`);
    }
  });
});

test('Stockfish in the resources folder comes before STOCKFISH, and that before PATH', () => {
  withDir((resources) => {
    assert.equal(pathsIn(resources, { CHESSAME_RESOURCES: resources, STOCKFISH: '/opt/stockfish' }).stockfishBinary, '/opt/stockfish');
    mkdirSync(join(resources, 'engines'));
    const stockfish = join(resources, 'engines', process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
    writeFileSync(stockfish, '');
    assert.equal(pathsIn(resources, { CHESSAME_RESOURCES: resources, STOCKFISH: '/opt/stockfish' }).stockfishBinary, stockfish);
  });
});

test('the desktop app names the Maia worker inside the app, since the server does not run from a checkout', () => {
  withDir((dir) => {
    assert.equal(pathsIn(dir, { CHESSAME_MAIA_WORKER: '/app/maia-worker.ts' }).maiaWorker, '/app/maia-worker.ts');
  });
});
