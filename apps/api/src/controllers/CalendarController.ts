/** Controller: public calendar links (story 50). See CalendarService. */
import type { Request, Response } from 'express';
import { HttpError } from '../middleware/errors';
import type { CalendarService } from '../services/CalendarService';

type IdParams = { id: string };

/** The secret travels as "Authorization: Bearer <secret>". */
const bearer = (req: Request) => /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? null;

export class CalendarController {
  constructor(private readonly service: CalendarService) {}

  create = (_req: Request, res: Response) => {
    res.status(201).json(this.service.create());
  };

  publish = (req: Request<IdParams>, res: Response) => {
    this.service.publish(req.params.id, bearer(req), req.body);
    res.status(204).end();
  };

  remove = (req: Request<IdParams>, res: Response) => {
    this.service.remove(req.params.id, bearer(req));
    res.status(204).end();
  };

  /** GET /api/calendar/<id>.ics: what calendar apps subscribe to. */
  feed = (req: Request<IdParams>, res: Response) => {
    const id = /^(.+)\.ics$/.exec(req.params.id)?.[1];
    if (!id) throw new HttpError(404, 'not_found', 'No such calendar');
    res
      .type('text/calendar; charset=utf-8')
      .set('Cache-Control', 'no-cache')
      .send(this.service.feed(id));
  };
}
