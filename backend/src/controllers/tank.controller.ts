import type { NextFunction, Request, Response } from 'express';
import type { AlertService } from '../services/alert.service';
import type { TankService } from '../services/tank.service';

export class TankController {
  constructor(
    private readonly tankService: TankService,
    private readonly alertService: AlertService,
  ) {}

  getLatest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const data = await this.tankService.getLatest(tank_id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  };

  getReadings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as {
        from?: string;
        to?: string;
        limit: number;
        cursor?: string;
      };
      const result = await this.tankService.getReadings(tank_id, query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  getAlerts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const items = await this.alertService.listAlerts(tank_id);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  };
}
