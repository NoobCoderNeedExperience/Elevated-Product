import { Router, type RequestHandler } from 'express';
import type { FeedingController } from '../controllers/feeding.controller';
import type { TankController } from '../controllers/tank.controller';
import { requireTankRole } from '../middleware/authorization.middleware';
import { userRateLimiter } from '../middleware/rate-limit.middleware';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validation.middleware';
import type { TankRepository } from '../repositories/tank.repository';
import {
  commandIdParamSchema,
  createFeedCommandSchema,
  feedingScheduleSchema,
} from '../schemas/feeding.schema';
import { readingsQuerySchema, tankIdParamSchema } from '../schemas/tank.schema';

export function createTankRouter(
  tankController: TankController,
  feedingController: FeedingController,
  requireUserAuth: RequestHandler,
  tankRepo: TankRepository,
  requirePrivilegedUserAuth: RequestHandler = requireUserAuth,
): Router {
  const router = Router();
  const requireViewer = requireTankRole(tankRepo, ['admin', 'viewer']);
  const requireAdmin = requireTankRole(tankRepo, ['admin']);

  router.get(
    '/:tank_id/latest',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    tankController.getLatest,
  );

  router.get(
    '/:tank_id/readings',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    validateQuery(readingsQuerySchema),
    tankController.getReadings,
  );

  router.get(
    '/:tank_id/alerts',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    tankController.getAlerts,
  );

  router.get(
    '/:tank_id/feed-commands',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    validateQuery(readingsQuerySchema),
    feedingController.listCommands,
  );

  router.post(
    '/:tank_id/feed-commands',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requirePrivilegedUserAuth,
    requireAdmin,
    validateBody(createFeedCommandSchema, 'INVALID_FEED_COMMAND'),
    feedingController.createCommand,
  );

  router.get(
    '/:tank_id/feed-commands/:command_id',
    userRateLimiter,
    validateParams(commandIdParamSchema),
    requireUserAuth,
    requireViewer,
    feedingController.getCommand,
  );

  router.get(
    '/:tank_id/feeding-schedule',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    feedingController.getSchedule,
  );

  router.put(
    '/:tank_id/feeding-schedule',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requirePrivilegedUserAuth,
    requireAdmin,
    validateBody(feedingScheduleSchema, 'INVALID_SCHEDULE'),
    feedingController.putSchedule,
  );

  return router;
}
