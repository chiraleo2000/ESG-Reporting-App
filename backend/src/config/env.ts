import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'node:path';

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

/** Kubernetes injects host/user/password separately; compose a URL when needed. */
function assembleConnectionUrls(): void {
  if (!process.env.DATABASE_URL && process.env.DATABASE_HOST) {
    const user = encodeURIComponent(process.env.DATABASE_USER || 'postgres');
    const password = encodeURIComponent(process.env.DATABASE_PASSWORD || '');
    const host = process.env.DATABASE_HOST;
    const port = process.env.DATABASE_PORT || '5432';
    const name = process.env.DATABASE_NAME || 'esg_reporting';
    process.env.DATABASE_URL = `postgresql://${user}:${password}@${host}:${port}/${name}`;
  }
  if (!process.env.REDIS_URL && process.env.REDIS_HOST) {
    const port = process.env.REDIS_PORT || '6379';
    const auth = process.env.REDIS_PASSWORD
      ? `:${encodeURIComponent(process.env.REDIS_PASSWORD)}@`
      : '';
    process.env.REDIS_URL = `redis://${auth}${process.env.REDIS_HOST}:${port}`;
  }
}

assembleConnectionUrls();

// Environment schema validation
const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('5000'),
  HOST: z.string().default('0.0.0.0'),
  
  // Database
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_POOL_MIN: z.string().default('2'),
  DATABASE_POOL_MAX: z.string().default('10'),
  
  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_TTL_SECONDS: z.string().default('86400'), // 24 hours
  
  // Authentication
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32).optional(),
  JWT_EXPIRES_IN: z.string().default('24h'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  MFA_ENCRYPTION_KEY: z.string().min(32).optional(),
  TRUST_PROXY: z.string().default('1'),
  
  // SERPAPI
  SERPAPI_KEY: z.string().optional(),
  SERPAPI_TIMEOUT_MS: z.string().default('10000'),
  
  // CORS
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  
  // Rate limiting (global /api limiter plus stricter auth/MFA limiters)
  RATE_LIMIT_WINDOW_MS: z.string().default('900000'), // 15 minutes
  RATE_LIMIT_MAX: z.string().optional(),
  AUTH_RATE_LIMIT_MAX: z.string().default('20'),
  MFA_RATE_LIMIT_MAX: z.string().default('10'),

  // Graceful shutdown: max time to wait for in-flight requests
  SHUTDOWN_TIMEOUT_MS: z.string().default('10000'),

  // File Upload
  MAX_FILE_SIZE_MB: z.string().default('100'),
  UPLOAD_DIR: z.string().default('./uploads'),
  
  // Grid EF Updates
  YEARLY_GRID_EF_UPDATE_SCHEDULE: z.string().default('0 0 15 1 *'), // Jan 15 yearly
  GRID_EF_API_URL: z.string().optional(),
  GRID_EF_API_KEY: z.string().optional(),
  
  // Audit Trail
  AUDIT_LOG_RETENTION_DAYS: z.string().default('2555'), // 7 years
  AUDIT_CLEANUP_SCHEDULE: z.string().default('0 0 1 * *'), // Monthly
  
  // Signatures
  SIGNATURE_AUTHORIZED_ROLES: z.string().default('owner,director,auditor'),
  SIGNATURE_SECRET: z.string().optional(),
  
  // Logging
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  LOG_FORMAT: z.enum(['json', 'pretty']).default('pretty'),
});

// Parse and validate environment
const parseEnv = () => {
  try {
    return envSchema.parse(process.env);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const missingVars = error.issues
        .map((e) => `${e.path.join('.')}: ${e.message}`)
        .join('\n');
      throw new Error(`Environment validation failed:\n${missingVars}`);
    }
    throw error;
  }
};

const env = parseEnv();

if (env.NODE_ENV === 'production') {
  if (!env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET is required in production');
  }
  if (!env.MFA_ENCRYPTION_KEY) {
    throw new Error('MFA_ENCRYPTION_KEY is required in production');
  }
}

/** Requests per window per IP when RATE_LIMIT_MAX is not set. */
function defaultRateLimitMax(nodeEnv: string | undefined): number {
  return nodeEnv === 'production' ? 500 : 2000;
}

// Configuration object
export const config = {
  // Server
  nodeEnv: env.NODE_ENV,
  port: Number.parseInt(env.PORT, 10),
  host: env.HOST,
  isDevelopment: env.NODE_ENV === 'development',
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  
  // Database
  database: {
    url: env.DATABASE_URL,
    poolMin: Number.parseInt(env.DATABASE_POOL_MIN, 10),
    poolMax: Number.parseInt(env.DATABASE_POOL_MAX, 10),
  },
  
  // Redis
  redis: {
    url: env.REDIS_URL,
    ttlSeconds: Number.parseInt(env.REDIS_TTL_SECONDS, 10),
  },
  
  // Authentication
  jwt: {
    secret: env.JWT_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET || `${env.JWT_SECRET}_refresh`,
    expiresIn: env.JWT_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  },

  mfa: {
    encryptionKey: env.MFA_ENCRYPTION_KEY || env.JWT_SECRET.slice(0, 32),
  },

  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  
  // SERPAPI
  serpapi: {
    key: env.SERPAPI_KEY,
    timeoutMs: Number.parseInt(env.SERPAPI_TIMEOUT_MS, 10),
  },
  
  // CORS
  cors: {
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
  },
  
  // Rate limiting
  rateLimit: {
    windowMs: Number.parseInt(env.RATE_LIMIT_WINDOW_MS, 10),
    maxRequests: env.RATE_LIMIT_MAX
      ? Number.parseInt(env.RATE_LIMIT_MAX, 10)
      : defaultRateLimitMax(env.NODE_ENV),
    authMax: Number.parseInt(env.AUTH_RATE_LIMIT_MAX, 10),
    mfaMax: Number.parseInt(env.MFA_RATE_LIMIT_MAX, 10),
  },

  // Graceful shutdown
  shutdownTimeoutMs: Number.parseInt(env.SHUTDOWN_TIMEOUT_MS, 10),

  // File Upload
  upload: {
    maxFileSizeMB: Number.parseInt(env.MAX_FILE_SIZE_MB, 10),
    maxFileSizeBytes: Number.parseInt(env.MAX_FILE_SIZE_MB, 10) * 1024 * 1024,
    uploadDir: env.UPLOAD_DIR,
    allowedTypes: ['.xlsx', '.csv', '.xls'],
  },
  
  // Grid EF Updates
  gridEF: {
    updateSchedule: env.YEARLY_GRID_EF_UPDATE_SCHEDULE,
    apiUrl: env.GRID_EF_API_URL,
    apiKey: env.GRID_EF_API_KEY,
    significantChangeThreshold: 0.05, // 5%
  },
  
  // Audit Trail
  audit: {
    retentionDays: Number.parseInt(env.AUDIT_LOG_RETENTION_DAYS, 10),
    cleanupSchedule: env.AUDIT_CLEANUP_SCHEDULE,
  },
  
  // Signatures
  signature: {
    authorizedRoles: env.SIGNATURE_AUTHORIZED_ROLES.split(',').map((r) => r.trim()),
    secret: env.SIGNATURE_SECRET,
  },
  
  // Logging
  logging: {
    level: env.LOG_LEVEL,
    format: env.LOG_FORMAT,
  },
  
  // Standards configuration
  standards: {
    EU_CBAM: {
      id: 'EU_CBAM',
      name: 'EU Carbon Border Adjustment Mechanism',
      country: 'EU',
      requiresSignature: false,
      requiresAuditTrail: false,
    },
    UK_CBAM: {
      id: 'UK_CBAM',
      name: 'UK Carbon Border Adjustment Mechanism',
      country: 'UK',
      requiresSignature: false,
      requiresAuditTrail: false,
    },
    CHINA_CARBON: {
      id: 'CHINA_CARBON',
      name: 'China Carbon Market',
      country: 'CN',
      requiresSignature: false,
      requiresAuditTrail: false,
    },
    JAPAN_MAFF: {
      id: 'JAPAN_MAFF',
      name: 'Japan MAFF ESG Guidelines',
      country: 'JP',
      requiresSignature: true,
      requiresAuditTrail: true,
    },
    KOREA_KESG: {
      id: 'KOREA_KESG',
      name: 'Korea K-ESG Disclosure',
      country: 'KR',
      requiresSignature: true,
      requiresAuditTrail: true,
    },
    THAILAND_ESG: {
      id: 'THAILAND_ESG',
      name: 'Thailand Thai-ESG',
      country: 'TH',
      requiresSignature: false,
      requiresAuditTrail: false,
    },
  },
  
  // Tier 2+ multiplier (not customizable)
  tier2PlusMultiplier: 1.3,
  
  // Report generation
  reports: {
    estimatedSecondsPerReport: 60,
    maxConcurrentGenerations: 3,
    expirationDays: 30,
  },
} as const;

export type Config = typeof config;
export default config;
