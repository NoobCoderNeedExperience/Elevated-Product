import { createApp } from './app';
import { loadEnv } from './config/env';
import { initFirebase } from './config/firebase';
import { DeviceRepository } from './repositories/device.repository';
import { FeedingRepository } from './repositories/feeding.repository';
import { FeedingScheduler } from './services/feeding-scheduler.service';
import { FeedingService } from './services/feeding.service';
import { systemClock } from './utils/clock';
import { createLogger } from './utils/logger';

const env = loadEnv();
const logger = createLogger(env.logLevel);
const firebase = initFirebase(env);
const app = createApp({ env, firebase });

const feedingService = new FeedingService(
  new FeedingRepository(firebase.db),
  new DeviceRepository(firebase.db),
  systemClock,
  env.feedingEnabled,
);
const feedingScheduler = new FeedingScheduler(feedingService, logger);

const server = app.listen(env.port, () => {
  logger.info({ port: env.port, env: env.nodeEnv }, 'Elevated Smart Aquarium API listening');
  if (env.feedingEnabled) {
    feedingScheduler.start();
  }
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down server gracefully');
  feedingScheduler.stop();
  server.close((err) => {
    if (err) {
      logger.error({ err: err.message }, 'Error during server shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
