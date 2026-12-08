import type { NextFunction, Request, Response } from 'express';
import type { FeedingService } from '../services/feeding.service';
import type { TelemetryService } from '../services/telemetry.service';
import type { FeedCommandStatus, TelemetryReadingPayload } from '../types';

export class DeviceController {
  constructor(
    private readonly telemetryService: TelemetryService,
    private readonly feedingService: FeedingService,
  ) {}

  postReading = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.telemetryService.ingestReading(
        req.deviceAuth!,
        req.validatedBody as TelemetryReadingPayload,
      );
      res.status(result.statusCode).json({
        message_id: result.message_id,
        received_at: result.received_at,
        duplicate: result.duplicate,
      });
    } catch (err) {
      next(err);
    }
  };

  getPendingFeedCommands = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const commands = await this.feedingService.getPendingForDevice(req.deviceAuth!);
      res.json({
        items: commands.map((c) => ({
          schema_version: c.schema_version,
          command_id: c.command_id,
          device_id: c.device_id,
          tank_id: c.tank_id,
          type: c.type,
          source: c.source,
          created_at: c.created_at,
          expires_at: c.expires_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  };

  postFeedCommandEvent = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { command_id } = req.validatedParams as { command_id: string };
      const body = req.validatedBody as {
        event_id: string;
        status: Exclude<FeedCommandStatus, 'pending'>;
        reason: string | null;
        reported_at: string | null;
        uptime_ms: number | null;
      };
      const result = await this.feedingService.recordDeviceEvent(
        req.deviceAuth!,
        command_id,
        body,
      );
      res.status(result.duplicate ? 200 : 201).json({
        command_id: result.command.command_id,
        event_id: result.event.event_id,
        status: result.command.status,
        received_at: result.event.received_at,
        duplicate: result.duplicate,
      });
    } catch (err) {
      next(err);
    }
  };
}
