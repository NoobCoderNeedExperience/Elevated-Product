import type { NextFunction, Request, Response } from 'express';
import type { AlertService } from '../services/alert.service';
import type { AnalyticsService } from '../services/analytics.service';

export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly alertService: AlertService,
  ) {}

  getAggregates = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as {
        from?: string;
        to?: string;
        format: 'json' | 'csv';
      };

      const items = await this.analyticsService.getMinuteAggregates(
        tank_id,
        query.from,
        query.to,
      );

      if (query.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.send(this.analyticsService.formatAggregatesCsv(items));
        return;
      }

      res.json({ tank_id, items });
    } catch (err) {
      next(err);
    }
  };

  recomputeAggregates = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as { from?: string; to?: string };
      const items = await this.analyticsService.computeMinuteAggregates(
        tank_id,
        query.from,
        query.to,
      );
      res.json({ tank_id, items });
    } catch (err) {
      next(err);
    }
  };

  postCalibration = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const body = req.validatedBody as {
        calibration_id: string;
        device_id?: string;
        standard_ph: number;
        measured_ph: number;
        calibrated_at?: string;
      };
      const record = await this.analyticsService.recordCalibration(
        tank_id,
        body,
        req.authUser?.uid,
      );
      if (!record.is_valid) {
        await this.alertService.raiseAlert(
          tank_id,
          record.device_id ?? 'unknown',
          'ph_calibration_issue',
          'ph',
          'warning',
          `pH calibration deviation (${record.deviation} pH) exceeds +/-0.1 pH`,
        );
      } else {
        await this.alertService.resolveAlert(tank_id, 'ph_calibration_issue', 'ph');
      }
      res.status(201).json(record);
    } catch (err) {
      next(err);
    }
  };

  getCalibrations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const items = await this.analyticsService.listCalibrations(tank_id);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  };

  getReadingsDataset = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as {
        from?: string;
        to?: string;
        format: 'json' | 'csv';
      };
      const items = await this.analyticsService.getReadingsDataset(
        tank_id,
        query.from,
        query.to,
      );
      if (query.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.send(this.analyticsService.formatReadingsCsv(items));
        return;
      }
      res.json({
        tank_id,
        items: items.map((r) => ({
          tank_id: r.tank_id,
          device_id: r.device_id,
          message_id: r.message_id,
          measured_at: r.measured_at,
          received_at: r.received_at,
          uptime_ms: r.uptime_ms,
          temperature_value: r.temperature.value,
          temperature_status: r.temperature.status,
          ph_value: r.ph.value,
          ph_status: r.ph.status,
          calibration_id: r.ph.calibration_id ?? null,
          quality_flags: r.quality_flags ?? [],
        })),
      });
    } catch (err) {
      next(err);
    }
  };

  getFeedEventsDataset = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tank_id } = req.validatedParams as { tank_id: string };
      const query = req.validatedQuery as {
        from?: string;
        to?: string;
        format: 'json' | 'csv';
      };
      const items = await this.analyticsService.getFeedEventsDataset(
        tank_id,
        query.from,
        query.to,
      );
      if (query.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.send(this.analyticsService.formatFeedEventsCsv(items));
        return;
      }
      res.json({
        tank_id,
        items: items.map((c) => ({
          tank_id: c.tank_id,
          command_id: c.command_id,
          source: c.source,
          created_at: c.created_at,
          expires_at: c.expires_at,
          final_status: c.status,
          reason: c.reason,
          reported_at: c.reported_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  };
}
