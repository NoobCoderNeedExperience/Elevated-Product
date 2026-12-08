import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { ApiError } from '../utils/errors';

function formatZodIssues(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const details: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : 'root';
    if (!details[key]) {
      details[key] = issue.message;
    }
  }
  return details;
}

export function validateParams<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      next(
        new ApiError(
          400,
          'INVALID_PARAMS',
          'URL parameters are invalid',
          formatZodIssues(result.error.issues),
        ),
      );
      return;
    }
    req.validatedParams = result.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(
        new ApiError(
          400,
          'INVALID_QUERY',
          'Query parameters are invalid',
          formatZodIssues(result.error.issues),
        ),
      );
      return;
    }
    req.validatedQuery = result.data;
    next();
  };
}

export function validateBody<T>(schema: ZodSchema<T>, errorCode = 'INVALID_REQUEST') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new ApiError(
          400,
          errorCode,
          'Request body is invalid',
          formatZodIssues(result.error.issues),
        ),
      );
      return;
    }
    req.validatedBody = result.data;
    next();
  };
}
