import type { Server } from 'node:http';
import app from './app';
import { config, db, cache } from './config';
import { logger } from './utils/logger';
import { initializeJobs, stopAllJobs } from './jobs';
import { loadSettingsIntoRuntime } from './services/settingsService';

const PORT = config.port;
const HOST = config.host;

let httpServer: Server | undefined;
let shuttingDown = false;

// Stop accepting connections and wait for in-flight requests to finish
const closeHttpServer = (): Promise<void> =>
  new Promise((resolve) => {
    if (!httpServer) {
      resolve();
      return;
    }
    httpServer.close(() => resolve());
    httpServer.closeIdleConnections?.();
  });

// Graceful shutdown handler
const gracefulShutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  // Hard stop if in-flight requests do not drain in time
  const forceExit = setTimeout(() => {
    logger.error(`Graceful shutdown timed out after ${config.shutdownTimeoutMs}ms; forcing exit`);
    process.exit(1);
  }, config.shutdownTimeoutMs);
  forceExit.unref();

  try {
    // Stop accepting new requests, let in-flight ones finish
    await closeHttpServer();

    // Stop scheduled jobs
    stopAllJobs();

    // Close database connections
    await db.close();

    // Close Redis connections
    await cache.close();

    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('Error during graceful shutdown:', error);
    process.exit(1);
  }
};
// Start server
const startServer = async () => {
  try {
    // Test database connection (allow startup even if DB is unavailable in development)
    try {
      const dbHealthy = await db.healthCheck();
      if (dbHealthy) {
        logger.info('Database connection established');
      } else {
        logger.warn('Database not available - some features will be limited');
      }
    } catch (dbError) {
      if (config.isDevelopment) {
        logger.warn('Database not available - running in limited mode');
        logger.warn('To enable full functionality, start PostgreSQL and run the schema');
      } else {
        throw dbError;
      }
    }
    
    // Test Redis connection (optional - don't fail if Redis is unavailable)
    try {
      const redisHealthy = await cache.healthCheck();
      if (redisHealthy) {
        logger.info('Redis connection established');
      } else {
        logger.warn('Redis not available - caching disabled');
      }
    } catch {
      logger.warn('Redis not available - caching disabled');
    }
    
    // Load administrator-managed settings (theme, cache, security policy, ...) from the database
    await loadSettingsIntoRuntime();

    // Start scheduled jobs
    if (!config.isTest) {
      initializeJobs();
      logger.info('Scheduled jobs started');
    }
    
    // Start HTTP server
    httpServer = app.listen(PORT, HOST, () => {
      logger.info(`🚀 ESG Reporting API Server running on http://${HOST}:${PORT}`);
      logger.info(`Environment: ${config.nodeEnv}`);
      logger.info(`Health check: http://${HOST}:${PORT}/health`);
      logger.info(`API endpoints: http://${HOST}:${PORT}/api`);
    });
    
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  void gracefulShutdown('uncaughtException');
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Start the server
void startServer();
