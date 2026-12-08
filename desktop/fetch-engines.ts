/** Puts Stockfish for this computer in engines/, where the desktop app bundles it from. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STOCKFISH = 'sf_19';

const SHA256: Record<string, string> = {
  'stockfish-macos-universal.tar.gz': 'a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77',
  'stockfish-linux-x86-64-universal.tar.gz': '9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f',
  'stockfish-linux-arm64-universal.tar.gz': 'fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01',
  'stockfish-windows-x86-64-universal.zip': '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7',
};

const { platform, arch } = process;
const out = 'engines';
const exe = platform === 'win32' ? '.exe' : '';
const work = mkdtempSync(join(tmpdir(), 'chessame-engines-'));

const run = (command: string, args: string[]) => execFileSync(command, args, { stdio: 'inherit' });

// Git for Windows puts a GNU tar first on the PATH, which can't open zips.
const tar = platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

async function unpack(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  const name = url.split('/').pop()!;
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== SHA256[name]) throw new Error(`${name} has SHA-256 ${sha256}, not ${SHA256[name] ?? 'a pinned one'}`);
  const archive = join(work, name);
  writeFileSync(archive, bytes);
  const dir = mkdtempSync(join(work, 'unpacked-'));
  run(tar, ['-xf', archive, '-C', dir]);
  return dir;
}

function install(from: string, name: string) {
  copyFileSync(from, join(out, name));
  chmodSync(join(out, name), 0o755);
}

async function stockfish() {
  const os = { darwin: 'macos', linux: 'linux', win32: 'windows' }[platform as string];
  const cpu = { x64: 'x86-64', arm64: 'arm64' }[arch as string];
  if (!os || !cpu) throw new Error(`Stockfish has no build for ${platform} ${arch}`);
  const name = os === 'macos' ? 'stockfish-macos-universal' : `stockfish-${os}-${cpu}-universal`;
  const ext = os === 'windows' ? 'zip' : 'tar.gz';
  const dir = join(await unpack(`https://github.com/official-stockfish/Stockfish/releases/download/${STOCKFISH}/${name}.${ext}`), 'stockfish');
  install(join(dir, name + exe), `stockfish${exe}`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
try {
  await stockfish();
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`Stockfish ${STOCKFISH} is in ${out}/`);
