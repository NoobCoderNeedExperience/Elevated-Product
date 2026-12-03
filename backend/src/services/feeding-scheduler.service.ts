import type { Logger } from '../utils/logger';
import type { FeedingService } from './feeding.service';

export class FeedingScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly feedingService: FeedingService,
    private readonly logger: Logger,
    private readonly intervalMs = 15_000,
  ) {}

  start(): void {
    if (this.timer) {
      return;
    }
    this.logger.info({ intervalMs: this.intervalMs }, 'Starting feeding schedule worker');
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref();
  }

  async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      const commands = await this.feedingService.triggerAllDueSchedules((tankId, err) => {
        this.logger.error(
          { tankId, err: err instanceof Error ? err.message : String(err) },
          'Scheduled feed check failed for tank',
        );
      });
      for (const cmd of commands) {
        this.logger.info(
          { tankId: cmd.tank_id, commandId: cmd.command_id },
          'Scheduled feed command created',
        );
      }
    } catch (err) {
      this.logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Feeding scheduler tick failed',
      );
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger.info('Stopped feeding schedule worker');
    }
  }
}
