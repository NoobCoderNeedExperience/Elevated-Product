import rateLimit from 'express-rate-limit';

export const deviceRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 120, // Supports 15s telemetry (4/min) + 2s command polling (30/min) with headroom
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many device requests, please slow down',
      },
    });
  },
});

export const userRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests, please try again later',
      },
    });
  },
});
