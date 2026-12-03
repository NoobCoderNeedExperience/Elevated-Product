import type { NextFunction, Request, Response } from 'express';
import type { TankRepository } from '../repositories/tank.repository';
import type { UserRole } from '../types';
import { ApiError } from '../utils/errors';

export function requireTankRole(tankRepo: TankRepository, allowedRoles: UserRole[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const uid = req.authUser?.uid;
      if (!uid) {
        next(new ApiError(401, 'UNAUTHENTICATED', 'Authentication required'));
        return;
      }

      const tankId = (req.validatedParams as { tank_id?: string } | undefined)?.tank_id ?? req.params.tank_id;
      if (!tankId || typeof tankId !== 'string') {
        next(new ApiError(400, 'INVALID_PARAMS', 'tank_id is required'));
        return;
      }

      const role = await tankRepo.getMemberRole(tankId, uid);
      if (!role) {
        next(new ApiError(403, 'FORBIDDEN', 'You do not have access to this tank'));
        return;
      }

      if (!allowedRoles.includes(role)) {
        next(new ApiError(403, 'INSUFFICIENT_ROLE', 'Your role does not permit this action'));
        return;
      }

      req.tankRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}
