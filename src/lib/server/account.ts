import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { API, type DeviceToken, signInWithLichess } from './chessame-server.ts';
import { USER_AGENT } from './sync.ts';

export const LICHESS = 'https://lichess.org';
const CLIENT_ID = 'open-chessame';
const PENDING_FOR = 10 * 60_000;

/** This machine's sign-in, kept outside chessame.db so copying the database never copies it. */
export interface Account extends DeviceToken {
  syncedAt?: string;
}

export function readAccount(file: string): Account | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function saveAccount(file: string, account: Account) {
  const next = `${file}.next`;
  writeFileSync(next, JSON.stringify(account), { mode: 0o600 });
  renameSync(next, file);
}

export function forgetAccount(file: string) {
  rmSync(file, { force: true });
}

interface Pending {
  verifier: string;
  redirect: string;
  /** Where to go once signed in, when sign-in started in this browser rather than the desktop app. */
  back?: string;
  at: number;
}

const pending = new Map<string, Pending>();

const base64url = (bytes: Buffer) => bytes.toString('base64url');

export function lichessSignInUrl(origin: string, back?: string, lichess = LICHESS): string {
  for (const [state, p] of pending) if (Date.now() - p.at > PENDING_FOR) pending.delete(state);
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  const redirect = `${origin}/auth/lichess/callback`;
  pending.set(state, { verifier, redirect, back, at: Date.now() });
  const url = new URL('/oauth', lichess);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirect,
    code_challenge_method: 'S256',
    code_challenge: base64url(createHash('sha256').update(verifier).digest()),
    state,
  }).toString();
  return url.href;
}

export const deviceName = () => hostname().replace(/\.local$/, '') || 'A computer';

interface Options {
  lichess?: string;
  api?: string;
  deviceName?: string;
}

/** Swaps Lichess's code for a Lichess token, and that for this machine's device token. */
export async function finishLichessSignIn(query: URLSearchParams, options: Options = {}): Promise<{ token: DeviceToken; back?: string }> {
  const lichess = options.lichess ?? LICHESS;
  const state = query.get('state') ?? '';
  const started = pending.get(state);
  pending.delete(state);
  if (!started || Date.now() - started.at > PENDING_FOR) throw new Error('This sign-in has expired. Start again from the Profile page.');
  const code = query.get('code');
  if (!code) throw new Error(query.get('error') === 'access_denied' ? 'You chose not to sign in.' : "Lichess didn't sign you in.");

  const response = await fetch(new URL('/api/token', lichess), {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: started.verifier, redirect_uri: started.redirect, client_id: CLIENT_ID }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => undefined);
  if (!response?.ok) throw new Error("Couldn't finish signing in with Lichess. Try again.");
  const lichessToken = ((await response.json()) as { access_token: string }).access_token;

  try {
    return { token: await signInWithLichess(lichessToken, options.deviceName ?? deviceName(), options.api ?? API), back: started.back };
  } catch (error) {
    await fetch(new URL('/api/token', lichess), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${lichessToken}`, 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    throw error;
  }
}
