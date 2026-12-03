import type { NextFunction, Request, Response } from 'express';
import type { AuthVerifier } from '../config/firebase';
import { ApiError } from '../utils/errors';

export function createUserAuthMiddleware(auth: AuthVerifier) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.get('authorization') ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) {
        next(new ApiError(401, 'UNAUTHENTICATED', 'Authentication token is required'));
        return;
      }

      const decoded = await auth.verifyIdToken(token);
      req.authUser = {
        uid: decoded.uid,
        email: decoded.email,
      };
      next();
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code.startsWith('auth/') ||
        (err instanceof Error && err.message.toLowerCase().includes('token'))
      ) {
        next(new ApiError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired'));
        return;
      }
      next(err);
    }
  };
}
