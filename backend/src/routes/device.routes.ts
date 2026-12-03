import { Router, type RequestHandler } from 'express';
import type { DeviceController } from '../controllers/device.controller';
import { deviceRateLimiter } from '../middleware/rate-limit.middleware';
import { validateBody, validateParams } from '../middleware/validation.middleware';
import { deviceCommandIdParamSchema, feedEventInputSchema } from '../schemas/feeding.schema';
import { deviceIdParamSchema, telemetryPayloadSchema } from '../schemas/telemetry.schema';

export function createDeviceRouter(
  controller: DeviceController,
  requireDeviceAuth: RequestHandler,
): Router {
  const router = Router();

  router.post(
    '/:device_id/readings',
    deviceRateLimiter,
    validateParams(deviceIdParamSchema),
    requireDeviceAuth,
    validateBody(telemetryPayloadSchema, 'INVALID_READING'),
    controller.postReading,
  );

  router.get(
    '/:device_id/feed-commands/pending',
    deviceRateLimiter,
    validateParams(deviceIdParamSchema),
    requireDeviceAuth,
    controller.getPendingFeedCommands,
  );

  router.post(
    '/:device_id/feed-commands/:command_id/events',
    deviceRateLimiter,
    validateParams(deviceCommandIdParamSchema),
    requireDeviceAuth,
    validateBody(feedEventInputSchema, 'INVALID_FEED_EVENT'),
    controller.postFeedCommandEvent,
  );

  return router;
}
