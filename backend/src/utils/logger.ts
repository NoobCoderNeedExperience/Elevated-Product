import pino from 'pino';

export function createLogger(level: string = 'info') {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'headers.authorization',
        '*.authorization',
        '*.token',
        '*.apiKey',
        '*.deviceApiKey',
        '*.token_hash',
      ],
      censor: '[REDACTED]',
    },
    base: { service: 'elevated-backend' },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export type Logger = ReturnType<typeof createLogger>;
