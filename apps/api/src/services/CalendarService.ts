/**
 * Service: public calendar links (story 50).
 *
 * A feed has a public id (the link calendars subscribe to) and a separate
 * secret (only the app that created it can publish or delete). Pages is
 * static, so the app pushes the .ics here whenever the board changes; online
 * calendars refresh it on their own schedule.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isCalendarFeed } from '@devbord/shared';
import { HttpError } from '../middleware/errors';
import type { CalendarStore } from '../models/CalendarStore';

const hash = (secret: string) => createHash('sha256').update(secret).digest();

export class CalendarService {
  constructor(
    private readonly store: CalendarStore,
    /** A ceiling so anonymous callers cannot fill the disk. */
    private readonly maxFeeds: number,
  ) {}

  /** A new, empty feed: its public id and the secret that publishes to it. */
  create(): { id: string; secret: string } {
    if (this.store.count() >= this.maxFeeds) {
      throw new HttpError(507, 'calendar_full', 'This server takes no more calendar links');
    }
    const id = randomBytes(16).toString('base64url');
    const secret = randomBytes(32).toString('base64url');
    this.store.create(id, hash(secret).toString('hex'));
    return { id, secret };
  }

  publish(id: string, secret: string | null, ics: unknown) {
    this.authorize(id, secret);
    if (!isCalendarFeed(ics))
      throw new HttpError(400, 'invalid_calendar', 'Not a DuckBord calendar');
    this.store.publish(id, ics);
  }

  remove(id: string, secret: string | null) {
    this.authorize(id, secret);
    this.store.remove(id);
  }

  /** The calendar behind a public link (404 until the app publishes it). */
  feed(id: string): string {
    const ics = this.store.get(id)?.ics;
    if (!ics) throw new HttpError(404, 'not_found', 'No such calendar');
    return ics;
  }

  private authorize(id: string, secret: string | null) {
    const row = this.store.get(id);
    if (!row) throw new HttpError(404, 'not_found', 'No such calendar');
    const expected = Buffer.from(row.secretHash, 'hex');
    if (!secret || !timingSafeEqual(hash(secret), expected)) {
      throw new HttpError(401, 'unauthorized', 'Wrong calendar secret');
    }
  }
}
