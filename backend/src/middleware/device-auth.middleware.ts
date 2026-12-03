import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '../config/env';
import type { DeviceRepository } from '../repositories/device.repository';
import { ApiError } from '../utils/errors';
import { sha256Hex, timingSafeEqualStr } from '../utils/rtdb';

export function createDeviceAuthMiddleware(deviceRepo: DeviceRepository, env: AppEnv) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.get('authorization') ?? '';
      const suppliedToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

      if (!suppliedToken) {
        next(new ApiError(401, 'UNAUTHORIZED_DEVICE', 'Device authentication token is required'));
        return;
      }

      const paramDeviceId =
        (req.validatedParams as { device_id?: string } | undefined)?.device_id ??
        req.params.device_id;

      if (!paramDeviceId || typeof paramDeviceId !== 'string') {
        next(new ApiError(400, 'INVALID_PARAMS', 'device_id is required'));
        return;
      }

      // 1. Check RTDB device registry (per-device hashed token)
      const deviceRecord = await deviceRepo.findById(paramDeviceId);
      if (deviceRecord) {
        if (deviceRecord.revoked) {
          next(new ApiError(403, 'DEVICE_REVOKED', 'Device credentials have been revoked'));
          return;
        }
        if (deviceRecord.token_hash) {
          const suppliedHash = sha256Hex(suppliedToken);
          if (!timingSafeEqualStr(suppliedHash, deviceRecord.token_hash)) {
            next(new ApiError(401, 'UNAUTHORIZED_DEVICE', 'Invalid device credentials'));
            return;
          }
          req.deviceAuth = {
            deviceId: deviceRecord.device_id,
            tankId: deviceRecord.tank_id,
          };
          next();
          return;
        }
      }

      // 2. Fallback to single-device env configuration only in non-production environments
      if (env.nodeEnv !== 'production' && env.deviceApiKey && env.deviceId && env.tankId) {
        if (!timingSafeEqualStr(suppliedToken, env.deviceApiKey)) {
          next(new ApiError(401, 'UNAUTHORIZED_DEVICE', 'Invalid device credentials'));
          return;
        }
        if (paramDeviceId !== env.deviceId) {
          next(new ApiError(403, 'DEVICE_NOT_ALLOWED', 'Device identity does not match credential'));
          return;
        }
        req.deviceAuth = {
          deviceId: env.deviceId,
          tankId: env.tankId,
        };
        next();
        return;
      }

      next(new ApiError(401, 'UNAUTHORIZED_DEVICE', 'Device is not registered or credentials are invalid'));
    } catch (err) {
      next(err);
    }
  };
}
