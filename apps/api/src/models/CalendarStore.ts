/**
 * Model: published calendar feeds (story 50) in SQLite (node:sqlite).
 *
 * The app publishes each subscribed board's .ics here, and online calendars
 * (Google Calendar, Outlook on the web) read it from the public link. Only
 * the secret's hash is kept: the app holds the secret itself.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface FeedRow {
  secretHash: string;
  ics: string | null;
}

export class CalendarStore {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS calendar_feeds (
         id TEXT PRIMARY KEY,
         secret_hash TEXT NOT NULL,
         ics TEXT,
         updated_at INTEGER NOT NULL
       )`,
    );
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM calendar_feeds').get() as { n: number }).n;
  }

  create(id: string, secretHash: string) {
    this.db
      .prepare(
        'INSERT INTO calendar_feeds (id, secret_hash, ics, updated_at) VALUES (?, ?, NULL, ?)',
      )
      .run(id, secretHash, Date.now());
  }

  get(id: string): FeedRow | null {
    const row = this.db
      .prepare('SELECT secret_hash, ics FROM calendar_feeds WHERE id = ?')
      .get(id) as { secret_hash: string; ics: string | null } | undefined;
    return row ? { secretHash: row.secret_hash, ics: row.ics } : null;
  }

  publish(id: string, ics: string) {
    this.db
      .prepare('UPDATE calendar_feeds SET ics = ?, updated_at = ? WHERE id = ?')
      .run(ics, Date.now(), id);
  }

  remove(id: string) {
    this.db.prepare('DELETE FROM calendar_feeds WHERE id = ?').run(id);
  }
}
