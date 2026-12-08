import crypto from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import type { AppEnv } from './config/env';
import type { FirebaseServices } from './config/firebase';
import { AnalyticsController } from './controllers/analytics.controller';
import { DeviceController } from './controllers/device.controller';
import { FeedingController } from './controllers/feeding.controller';
import { TankController } from './controllers/tank.controller';
import { createDeviceAuthMiddleware } from './middleware/device-auth.middleware';
import { createErrorHandler } from './middleware/error.middleware';
import { createUserAuthMiddleware } from './middleware/user-auth.middleware';
import { DeviceRepository } from './repositories/device.repository';
import { FeedingRepository } from './repositories/feeding.repository';
import { ReadingRepository } from './repositories/reading.repository';
import { TankRepository } from './repositories/tank.repository';
import { createAnalyticsRouter } from './routes/analytics.routes';
import { createDeviceRouter } from './routes/device.routes';
import { createHealthRouter } from './routes/health.routes';
import { createTankRouter } from './routes/tank.routes';
import { AlertService } from './services/alert.service';
import { AnalyticsService } from './services/analytics.service';
import { FeedingService } from './services/feeding.service';
import { TankService } from './services/tank.service';
import { TelemetryService } from './services/telemetry.service';
import { systemClock, type Clock } from './utils/clock';
import { ApiError } from './utils/errors';
import { createLogger } from './utils/logger';

export interface AppDependencies {
  env: AppEnv;
  firebase: FirebaseServices;
  clock?: Clock;
}

export function createApp({ env, firebase, clock = systemClock }: AppDependencies): Express {
  const app = express();
  const logger = createLogger(env.logLevel);

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const incoming = req.get('x-request-id');
    const requestId =
      incoming && /^[A-Za-z0-9_-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new ApiError(403, 'CORS_FORBIDDEN', 'Origin is not allowed by CORS'));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '32kb' }));
  if (env.nodeEnv !== 'test') {
    app.use(pinoHttp({ logger, genReqId: (req) => req.requestId ?? crypto.randomUUID() }));
  }

  // Repositories
  const deviceRepo = new DeviceRepository(firebase.db);
  const readingRepo = new ReadingRepository(firebase.db);
  const tankRepo = new TankRepository(firebase.db);
  const feedingRepo = new FeedingRepository(firebase.db);

  // Services
  const alertService = new AlertService(tankRepo, clock);
  const analyticsService = new AnalyticsService(readingRepo, tankRepo, clock, feedingRepo);
  const telemetryService = new TelemetryService(
    readingRepo,
    deviceRepo,
    analyticsService,
    alertService,
    clock,
  );
  const tankService = new TankService(readingRepo, deviceRepo, clock);
  const feedingService = new FeedingService(
    feedingRepo,
    deviceRepo,
    clock,
    env.feedingEnabled,
  );

  // Middleware
  const requireUserAuth = createUserAuthMiddleware(firebase.auth);
  const requirePrivilegedUserAuth = createUserAuthMiddleware(firebase.auth, {
    checkRevoked: true,
  });
  const requireDeviceAuth = createDeviceAuthMiddleware(deviceRepo, env);

  // Controllers
  const deviceController = new DeviceController(telemetryService, feedingService);
  const tankController = new TankController(tankService, alertService);
  const analyticsController = new AnalyticsController(analyticsService, alertService);
  const feedingController = new FeedingController(feedingService);

  // Routes
  const healthRouter = createHealthRouter(clock);
  app.use('/api/v1/health', healthRouter);
  app.use('/health', healthRouter);

  app.use('/api/v1/devices', createDeviceRouter(deviceController, requireDeviceAuth));
  app.use(
    '/api/v1/tanks',
    createTankRouter(
      tankController,
      feedingController,
      requireUserAuth,
      tankRepo,
      requirePrivilegedUserAuth,
    ),
  );
  app.use(
    '/api/v1/tanks',
    createAnalyticsRouter(
      analyticsController,
      requireUserAuth,
      tankRepo,
      requirePrivilegedUserAuth,
    ),
  );

  // 404 handler
  app.use((_req, _res, next) => {
    next(new ApiError(404, 'NOT_FOUND', 'Endpoint not found'));
  });

  // Centralized error handler
  app.use(createErrorHandler(logger));

  return app;
}
