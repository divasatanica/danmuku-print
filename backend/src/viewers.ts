import { DatabaseSync } from 'node:sqlite';

export class Viewers {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path, { timeout: 5000 });
    try {
      this.db.exec('BEGIN IMMEDIATE;');
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS viewers (
          number INTEGER PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          nickname TEXT
        ) STRICT
      `);
      const columns = this.db.prepare('PRAGMA table_info(viewers)').all();
      if (!columns.some(column => column.name === 'nickname')) {
        this.db.exec('ALTER TABLE viewers ADD COLUMN nickname TEXT;');
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  lookup(uid: string): number | undefined {
    const row = this.db.prepare('SELECT number FROM viewers WHERE uid = ?').get(uid);
    return row?.number as number | undefined;
  }

  numberFor(uid: string, nickname: string): number {
    const row = this.db.prepare(`
      INSERT INTO viewers (uid, nickname) VALUES (?, ?)
      ON CONFLICT(uid) DO UPDATE SET nickname = excluded.nickname
      RETURNING number
    `).get(uid, nickname);
    return row!.number as number;
  }

  close(): void {
    this.db.close();
  }
}
