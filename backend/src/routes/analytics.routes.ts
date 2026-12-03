import { Router, type RequestHandler } from 'express';
import type { AnalyticsController } from '../controllers/analytics.controller';
import { requireTankRole } from '../middleware/authorization.middleware';
import { userRateLimiter } from '../middleware/rate-limit.middleware';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validation.middleware';
import type { TankRepository } from '../repositories/tank.repository';
import {
  analyticsQuerySchema,
  calibrationInputSchema,
  tankIdParamSchema,
} from '../schemas/tank.schema';

export function createAnalyticsRouter(
  controller: AnalyticsController,
  requireUserAuth: RequestHandler,
  tankRepo: TankRepository,
  requirePrivilegedUserAuth: RequestHandler = requireUserAuth,
): Router {
  const router = Router();
  const requireViewer = requireTankRole(tankRepo, ['admin', 'viewer']);
  const requireAdmin = requireTankRole(tankRepo, ['admin']);

  router.get(
    '/:tank_id/analytics/aggregates',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    validateQuery(analyticsQuerySchema),
    controller.getAggregates,
  );

  router.post(
    '/:tank_id/analytics/aggregates/recompute',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requirePrivilegedUserAuth,
    requireAdmin,
    validateQuery(analyticsQuerySchema),
    controller.recomputeAggregates,
  );

  router.get(
    '/:tank_id/calibrations',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    controller.getCalibrations,
  );

  router.post(
    '/:tank_id/calibrations',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requirePrivilegedUserAuth,
    requireAdmin,
    validateBody(calibrationInputSchema, 'INVALID_CALIBRATION'),
    controller.postCalibration,
  );

  router.get(
    '/:tank_id/analytics/readings',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    validateQuery(analyticsQuerySchema),
    controller.getReadingsDataset,
  );

  router.get(
    '/:tank_id/analytics/feed-events',
    userRateLimiter,
    validateParams(tankIdParamSchema),
    requireUserAuth,
    requireViewer,
    validateQuery(analyticsQuerySchema),
    controller.getFeedEventsDataset,
  );

  return router;
}
