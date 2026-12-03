import type { NextFunction, Request, Response } from 'express';
import type { FeedingService } from '../services/feeding.service';
import type { FeedingSchedule } from '../types';

export class FeedingController {
  constructor(private readonly feedingService: FeedingService) {}

  createCommand = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const body = req.validatedBody as {
        idempotency_key: string;
        source: 'manual' | 'schedule';
      };
      const result = await this.feedingService.createCommand(tank_id, body);
      res.status(result.created ? 202 : 200).json({
        command_id: result.command.command_id,
        status: result.command.status,
        created_at: result.command.created_at,
        expires_at: result.command.expires_at,
      });
    } catch (err) {
      next(err);
    }
  };

  listCommands = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as {
        from?: string;
        to?: string;
        limit: number;
        cursor?: string;
      };
      const result = await this.feedingService.listCommands(tank_id, query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  getCommand = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id, command_id } = req.validatedParams as {
        tank_id: string;
        command_id: string;
      };
      const cmd = await this.feedingService.getCommand(tank_id, command_id);
      res.json({
        command_id: cmd.command_id,
        status: cmd.status,
        reason: cmd.reason,
        created_at: cmd.created_at,
        reported_at: cmd.reported_at,
        received_at: cmd.received_at,
      });
    } catch (err) {
      next(err);
    }
  };

  getSchedule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const schedule = await this.feedingService.getSchedule(tank_id);
      res.json(
        schedule ?? {
          schedule_id: null,
          enabled: false,
          timezone: 'Asia/Ho_Chi_Minh',
          days_of_week: [],
          times: [],
        },
      );
    } catch (err) {
      next(err);
    }
  };

  putSchedule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const body = req.validatedBody as FeedingSchedule;
      const saved = await this.feedingService.updateSchedule(tank_id, body);
      res.json(saved);
    } catch (err) {
      next(err);
    }
  };
}
