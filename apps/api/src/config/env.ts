import { z } from 'zod';

const BoolString = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8081),
  APP_MODE: z.enum(['TRAINING', 'LIVE']).default('TRAINING'),
  LIVE_MODE_ENABLED: BoolString,
  /** Cache for marketplace vocabulary / exchange rates (0 disables – used by tests). */
  SEARCH_CACHE_TTL_MS: z.coerce.number().int().min(0).default(30_000),
  /** HMAC secret of the training payment simulator (Secret Manager in cloud). */
  PAYMENT_SIMULATOR_SECRET: z.string().min(16).default('dev-only-simulator-secret-change-me'),
  /** Simulated platform commission on each sale, basis points (500 = 5%). */
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(5000).default(500),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  FIREBASE_PROJECT_ID: z.string().min(1).default('demo-vgtrade'),
  /** Defaults to <project>.appspot.com when unset. */
  FIREBASE_STORAGE_BUCKET: z.string().min(3).optional(),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
});

export type AppEnv = z.infer<typeof EnvSchema>;

/**
 * Parse and validate process env. Refuses to start in LIVE mode unless it has been explicitly
 * enabled (spec: live business functionality is disabled by default – SEC05).
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const env = EnvSchema.parse(source);
  if (env.APP_MODE === 'LIVE' && !env.LIVE_MODE_ENABLED) {
    throw new Error(
      'APP_MODE=LIVE requires LIVE_MODE_ENABLED=true. Live commerce is disabled until legal, payment and operational approvals are complete.',
    );
  }
  if (env.NODE_ENV === 'production' && env.PAYMENT_SIMULATOR_SECRET.startsWith('dev-only')) {
    throw new Error('PAYMENT_SIMULATOR_SECRET must be set from Secret Manager in production');
  }
  return env;
}

export const APP_ENV = Symbol('APP_ENV');
