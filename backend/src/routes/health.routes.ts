import { Router } from 'express';
import type { Clock } from '../utils/clock';

export function createHealthRouter(clock: Clock): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'elevated-backend',
      timestamp: clock.nowIso(),
    });
  });

  return router;
}
