// Test setup file
import { config } from 'dotenv';
import path from 'node:path';

// Load test environment, then local gitignored .env files so DATABASE_URL matches docker compose.
config({ path: '.env.test', quiet: true });
config({ path: path.resolve(__dirname, '../.env'), quiet: true });
config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

function resolveTestDatabaseUrl(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  const password = process.env.POSTGRES_PASSWORD || process.env.DATABASE_PASSWORD;
  if (!password) {
    throw new Error(
      'DATABASE_URL is required for backend tests. Set DATABASE_URL, or POSTGRES_PASSWORD / DATABASE_PASSWORD, via the environment or a local gitignored .env file.'
    );
  }

  const user = process.env.POSTGRES_USER || process.env.DATABASE_USER || 'postgres';
  const host = process.env.DATABASE_HOST || 'localhost';
  const port = process.env.DATABASE_PORT || '5434';
  const name = process.env.POSTGRES_DB || process.env.DATABASE_NAME || 'esg_reporting';
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
}

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-unit-testing-32chars';
process.env.JWT_REFRESH_SECRET = 'test-jwt-refresh-secret-for-unit-testing-32';
process.env.MFA_ENCRYPTION_KEY = 'test-mfa-encryption-key-32chars!!';
process.env.DATABASE_URL = resolveTestDatabaseUrl();
if (!process.env.REDIS_URL) {
  process.env.REDIS_URL = 'redis://localhost:6379';
}

// Global test utilities
declare global {
  namespace NodeJS {
    interface Global {
      testUser: {
        email: string;
        password: string;
        token?: string;
      };
    }
  }
}

// Increase timeout for integration tests
jest.setTimeout(30000);

// Clean up after all tests
afterAll(async () => {
  // Allow connections to close
  await new Promise(resolve => setTimeout(resolve, 500));
});
