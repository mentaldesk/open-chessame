import type { DatabaseSync } from 'node:sqlite';
import { forgetAccount, readAccount, saveAccount } from './account.ts';
import { API, ApiError, ChessameServer, type DeviceToken, type LichessAccount, type Me } from './chessame-server.ts';
import { accountFile } from './paths.ts';
import { forgetServer, syncProgress } from './sync-progress.ts';
import { adoptLichessUser } from './sync.ts';
import { appDb } from './tree.ts';

const EVERY = 10 * 60_000;
const FIRST_RETRY = 30_000;
const SIGNED_OUT = 'This machine was signed out, from another machine or because the account was deleted.';

export interface SyncStatus {
  lichess?: LichessAccount;
  deviceId?: string;
  syncedAt?: string;
  syncing: boolean;
  error?: string;
  retryAt?: string;
  /** The server no longer takes this version's syncs. */
  update: boolean;
  /** Why this machine was signed out without the player asking. */
  signedOut?: string;
}

/** Keeps this machine in sync with the server while it's signed in, one sync at a time. */
export class Syncer {
  private running?: Promise<void>;
  private again = false;
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private error?: string;
  private retryAt?: number;
  private update = false;
  private signedOut?: string;

  private readonly db: () => DatabaseSync;
  private readonly file: string;
  private readonly api: string;

  constructor(db: () => DatabaseSync, file = accountFile, api = API) {
    this.db = db;
    this.file = file;
    this.api = api;
  }

  status(): SyncStatus {
    const account = readAccount(this.file);
    return {
      lichess: account?.lichess,
      deviceId: account?.deviceId,
      syncedAt: account?.syncedAt,
      syncing: !!this.running,
      error: this.error,
      retryAt: this.retryAt === undefined ? undefined : new Date(this.retryAt).toISOString(),
      update: this.update,
      signedOut: this.signedOut,
    };
  }

  /** Syncs now, or once more after the sync that's running. Never throws: a failure tries again later. */
  sync(): Promise<void> {
    if (this.update || !readAccount(this.file)) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    return (this.running = this.run().finally(() => (this.running = undefined)));
  }

  private async run() {
    clearTimeout(this.timer);
    try {
      do {
        this.again = false;
        await this.once();
      } while (this.again);
      this.failures = 0;
      this.error = this.retryAt = undefined;
      this.wait(EVERY);
    } catch (error) {
      this.failed(error);
    }
  }

  private async once() {
    const account = readAccount(this.file);
    if (!account) return;
    const db = this.db();
    await syncProgress(db, new ChessameServer(account.deviceToken, this.api));
    const now = readAccount(this.file);
    if (now?.deviceToken !== account.deviceToken) return;
    if (!now.syncedAt && adoptLichessUser(db, now.lichess.username)) this.again = true;
    saveAccount(this.file, { ...now, syncedAt: new Date().toISOString() });
  }

  private failed(error: unknown) {
    const status = (error as ApiError).status;
    if (status === 401) return this.forget(SIGNED_OUT);
    if (status === 426) {
      this.update = true;
      this.error = this.retryAt = undefined;
      return clearTimeout(this.timer);
    }
    console.error('Sync failed:', error);
    this.failures++;
    this.error = (error as Error).message;
    const wait = Math.min(FIRST_RETRY * 2 ** (this.failures - 1), EVERY);
    this.retryAt = Date.now() + wait;
    this.wait(wait);
  }

  private wait(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
    this.timer.unref?.();
  }

  /** The promise is the first sync, which sends everything on this machine and takes the account's. */
  signIn(token: DeviceToken): Promise<void> {
    saveAccount(this.file, token);
    this.failures = 0;
    this.error = this.retryAt = this.signedOut = undefined;
    return (this.running ?? Promise.resolve())
      .then(() => {
        forgetServer(this.db());
        return this.sync();
      })
      .catch((error) => this.failed(error));
  }

  /** Signs this machine out, on the server too when it can be reached. */
  async signOut() {
    const account = readAccount(this.file);
    if (account) await new ChessameServer(account.deviceToken, this.api).signOut(account.deviceId).catch(() => undefined);
    this.forget();
  }

  async signOutDevice(id: string) {
    if (id === readAccount(this.file)?.deviceId) return this.signOut();
    await this.call((s) => s.signOut(id));
  }

  async deleteAccount() {
    await this.call((s) => s.deleteAccount());
    this.forget();
  }

  me(): Promise<Me> {
    return this.call((s) => s.me());
  }

  export(): Promise<Response> {
    return this.call((s) => s.export());
  }

  private async call<T>(use: (server: ChessameServer) => Promise<T>): Promise<T> {
    const account = readAccount(this.file);
    if (!account) throw new ApiError(401, 'This machine is not signed in.');
    try {
      return await use(new ChessameServer(account.deviceToken, this.api));
    } catch (error) {
      const status = (error as ApiError).status;
      if (status === 401) this.forget(SIGNED_OUT);
      if (status === 426) this.update = true;
      throw error;
    }
  }

  private forget(signedOut?: string) {
    forgetAccount(this.file);
    clearTimeout(this.timer);
    this.failures = 0;
    this.error = this.retryAt = undefined;
    this.signedOut = signedOut;
  }
}

export const syncer = new Syncer(appDb);
