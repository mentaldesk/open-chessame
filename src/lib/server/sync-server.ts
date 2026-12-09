import { randomUUID } from 'node:crypto';

/** The most rows in one push, or in one page of a pull. */
export const BATCH = 1000;

/** A row as the app sends it: `data` holds its columns, `key` its primary key. */
export interface PushRow {
  table: string;
  key: string;
  data: Record<string, unknown>;
}

/** A row as the server stores it, numbered in the order it last changed for this player. */
export interface PulledRow extends PushRow {
  n: number;
}

export interface PullPage {
  /** Changes when the server is restored from a backup. */
  epoch: string;
  /** Up to BATCH rows numbered above `after`, in order. */
  rows: PulledRow[];
}

/** What the app needs from the Open Chessame server, for one signed-in player. */
export interface SyncServer {
  push(rows: PushRow[]): Promise<void>;
  pull(after: number): Promise<PullPage>;
}

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The server's side of the contract, kept in memory. */
export class MemoryServer implements SyncServer {
  epoch = randomUUID();
  private last = 0;
  private rows = new Map<string, PulledRow>();

  async push(rows: PushRow[]) {
    if (rows.length > BATCH) throw new Error(`A push takes at most ${BATCH} rows`);
    for (const { table, key, data } of wire(rows)) {
      const id = JSON.stringify([table, key]);
      this.rows.set(id, { n: ++this.last, table, key, data: { ...this.rows.get(id)?.data, ...data } });
    }
  }

  async pull(after: number): Promise<PullPage> {
    const rows = [...this.rows.values()].filter((r) => r.n > after).sort((a, b) => a.n - b.n).slice(0, BATCH);
    return wire({ epoch: this.epoch, rows });
  }

  /** A copy of the server as it stands, as a backup would keep it. */
  backup(): MemoryServer {
    const copy = new MemoryServer();
    copy.last = this.last;
    copy.rows = new Map(wire([...this.rows]));
    return copy;
  }

  /** Goes back to a backup, under a new epoch. */
  restore(backup: MemoryServer) {
    this.last = backup.last;
    this.rows = new Map(wire([...backup.rows]));
    this.epoch = randomUUID();
  }
}
