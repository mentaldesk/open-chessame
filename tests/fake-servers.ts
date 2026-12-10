import { createHash, randomUUID } from 'node:crypto';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Device, LichessAccount } from '../src/lib/server/chessame-server.ts';
import { BATCH, MemoryServer } from '../src/lib/server/sync-server.ts';

type Handler = (req: IncomingMessage, url: URL, body: string) => Promise<{ status: number; body?: unknown; type?: string }>;

async function listen(handle: Handler) {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const out = await handle(req, new URL(req.url!, 'http://localhost'), body);
    const text = out.body === undefined ? undefined : typeof out.body === 'string' ? out.body : JSON.stringify(out.body);
    res.writeHead(out.status, text === undefined ? {} : { 'Content-Type': out.type ?? 'application/json' });
    res.end(text);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const bearer = (req: IncomingMessage) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];

/** Lichess's OAuth endpoints, with `approve` standing in for the player saying yes on Lichess's page. */
export async function fakeLichess() {
  const codes = new Map<string, { challenge: string; redirect: string; account: LichessAccount }>();
  const tokens = new Map<string, LichessAccount>();
  const revoked: string[] = [];
  const server = await listen(async (req, url, body) => {
    if (url.pathname !== '/api/token') return { status: 404 };
    if (req.method === 'DELETE') {
      const token = bearer(req)!;
      tokens.delete(token);
      revoked.push(token);
      return { status: 204 };
    }
    const form = new URLSearchParams(body);
    const code = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    const verified = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!code || form.get('grant_type') !== 'authorization_code' || form.get('client_id') !== 'open-chessame' || form.get('redirect_uri') !== code.redirect || verified !== code.challenge) {
      return { status: 400, body: { error: 'invalid_grant' } };
    }
    const token = `lio_${randomUUID()}`;
    tokens.set(token, code.account);
    return { status: 200, body: { token_type: 'Bearer', access_token: token, expires_in: 31536000 } };
  });
  return {
    ...server,
    tokens,
    revoked,
    /** The query Lichess sends back to the redirect URI once the player approves. */
    approve(authorize: string, account: LichessAccount): URLSearchParams {
      const params = new URL(authorize).searchParams;
      const code = `code-${randomUUID()}`;
      codes.set(code, { challenge: params.get('code_challenge')!, redirect: params.get('redirect_uri')!, account });
      return new URLSearchParams({ code, state: params.get('state')! });
    },
  };
}

interface Player {
  lichess: LichessAccount;
  server: MemoryServer;
  devices: (Omit<Device, 'current'> & { token: string })[];
}

/** The Open Chessame server's HTTP contract, keeping each player's rows in a MemoryServer. Like the real one, it has one epoch for every player. */
export async function fakeChessame(lichess: Awaited<ReturnType<typeof fakeLichess>>) {
  const players = new Map<string, Player>();
  const requests: { method: string; path: string; version?: string; token?: string; rows?: number }[] = [];
  const settings = { minVersion: 1, maxRows: BATCH };
  const epoch = randomUUID();

  const server = await listen(async (req, url, body) => {
    const token = bearer(req);
    requests.push({ method: req.method!, path: url.pathname, version: req.headers['sync-version'] as string, token, rows: url.pathname === '/v1/sync/push' ? JSON.parse(body).rows.length : undefined });
    if (!(Number(req.headers['sync-version']) >= settings.minVersion)) return { status: 426 };
    const now = new Date().toISOString();

    if (req.method === 'POST' && url.pathname === '/v1/auth/lichess') {
      const { lichessToken, deviceName } = JSON.parse(body);
      const account = lichess.tokens.get(lichessToken);
      if (!account) return { status: 401 };
      lichess.tokens.delete(lichessToken);
      lichess.revoked.push(lichessToken);
      const player = players.get(account.id) ?? { lichess: account, server: Object.assign(new MemoryServer(), { epoch }), devices: [] };
      players.set(account.id, player);
      const device = { id: randomUUID(), name: deviceName, createdAt: now, lastSeenAt: now, token: randomUUID() };
      player.devices.push(device);
      return { status: 200, body: { deviceToken: device.token, deviceId: device.id, lichess: account } };
    }

    const player = [...players.values()].find((p) => p.devices.some((d) => d.token === token));
    const device = player?.devices.find((d) => d.token === token);
    if (!player || !device) return { status: 401 };
    device.lastSeenAt = now;
    const path = `${req.method} ${url.pathname}`;

    if (path === 'GET /v1/me') {
      return { status: 200, body: { lichess: player.lichess, devices: player.devices.map(({ token: _, ...d }) => ({ ...d, current: d.id === device.id })) } };
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/v1/devices/')) {
      const id = decodeURIComponent(url.pathname.slice('/v1/devices/'.length));
      if (!player.devices.some((d) => d.id === id)) return { status: 404 };
      player.devices = player.devices.filter((d) => d.id !== id);
      return { status: 204 };
    }
    if (path === 'POST /v1/sync/push') {
      const { rows } = JSON.parse(body);
      if (rows.length > settings.maxRows) return { status: 413 };
      await player.server.push(rows);
      return { status: 204 };
    }
    if (path === 'GET /v1/sync/pull') return { status: 200, body: await player.server.pull(Number(url.searchParams.get('after'))) };
    if (path === 'GET /v1/export') {
      const rows = [];
      for (let after = 0, page; (page = await player.server.pull(after)).rows.length; after = page.rows.at(-1)!.n) rows.push(...page.rows);
      return { status: 200, body: rows.map((r) => JSON.stringify(r) + '\n').join(''), type: 'application/x-ndjson' };
    }
    if (path === 'DELETE /v1/account') {
      players.delete(player.lichess.id);
      return { status: 204 };
    }
    return { status: 404 };
  });
  return { ...server, players, requests, settings };
}
