import { BATCH, type PullPage, type PushRow, type SyncServer } from './sync-server.ts';

export const API = process.env.CHESSAME_API ?? 'https://api.chessame.net';

/** Raised when the app's side of the contract changes; the server answers 426 below its minimum. */
export const SYNC_VERSION = 1;

export interface LichessAccount {
  id: string;
  username: string;
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface Me {
  lichess: LichessAccount;
  devices: Device[];
}

export interface DeviceToken {
  deviceToken: string;
  deviceId: string;
  lichess: LichessAccount;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MESSAGES: Record<number, string> = {
  401: 'This machine is no longer signed in.',
  404: "That machine isn't signed in.",
  413: 'Too much to send at once.',
  426: 'This version of Open Chessame can no longer sync. Update it to sync again.',
  429: 'Too many tries. Wait a few minutes and try again.',
};

const messageFor = (status: number) =>
  MESSAGES[status] ?? (status >= 500 ? `The Open Chessame server had a problem (${status}).` : `The Open Chessame server answered ${status}.`);

async function call(base: string, path: string, init: { method?: string; token?: string; body?: unknown; timeout?: number } = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(new URL(path, base), {
      method: init.method ?? 'GET',
      headers: {
        'Sync-Version': String(SYNC_VERSION),
        ...(init.token && { Authorization: `Bearer ${init.token}` }),
        ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init.timeout ?? 30_000),
    });
  } catch {
    throw new ApiError(0, "Couldn't reach the Open Chessame server.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ApiError(response.status, messageFor(response.status));
  }
  return response;
}

/** Swaps a Lichess token, which the server revokes once it has read the account, for this machine's own token. */
export async function signInWithLichess(lichessToken: string, deviceName: string, base = API): Promise<DeviceToken> {
  return (await call(base, '/v1/auth/lichess', { method: 'POST', body: { lichessToken, deviceName } })).json();
}

export class ChessameServer implements SyncServer {
  private readonly token: string;
  private readonly base: string;

  constructor(token: string, base = API) {
    this.token = token;
    this.base = base;
  }

  private call(path: string, init: Parameters<typeof call>[2] = {}) {
    return call(this.base, path, { ...init, token: this.token });
  }

  /** A push the server finds too big goes again in halves. */
  async push(rows: PushRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      try {
        await this.call('/v1/sync/push', { method: 'POST', body: { rows: batch } });
      } catch (error) {
        if ((error as ApiError).status !== 413 || batch.length === 1) throw error;
        const half = Math.ceil(batch.length / 2);
        await this.push(batch.slice(0, half));
        await this.push(batch.slice(half));
      }
    }
  }

  async pull(after: number): Promise<PullPage> {
    return (await this.call(`/v1/sync/pull?after=${after}`)).json();
  }

  async me(): Promise<Me> {
    return (await this.call('/v1/me')).json();
  }

  async signOut(deviceId: string): Promise<void> {
    await this.call(`/v1/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
  }

  async export(): Promise<Response> {
    return this.call('/v1/export', { timeout: 10 * 60_000 });
  }

  async deleteAccount(): Promise<void> {
    await this.call('/v1/account', { method: 'DELETE' });
  }
}
