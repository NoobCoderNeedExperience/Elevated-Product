import type { UserRole } from './index';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      authUser?: {
        uid: string;
        email?: string;
      };
      tankRole?: UserRole;
      deviceAuth?: {
        deviceId: string;
        tankId: string;
      };
      validatedParams?: unknown;
      validatedQuery?: unknown;
      validatedBody?: unknown;
    }
  }
}

export {};
