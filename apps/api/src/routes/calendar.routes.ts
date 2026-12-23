/** Routes: public calendar links (story 50). No logic lives here. */
import express, { Router } from 'express';
import { CALENDAR_FEED_MAX } from '@devbord/shared';
import type { CalendarController } from '../controllers/CalendarController';

export function calendarRoutes(controller: CalendarController): Router {
  return Router()
    .post('/', controller.create)
    .put(
      '/:id',
      express.text({ type: 'text/calendar', limit: CALENDAR_FEED_MAX }),
      controller.publish,
    )
    .delete('/:id', controller.remove)
    .get('/:id', controller.feed);
}
