import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config, db, cache } from './config';
import { requestLogger } from './utils/logger';
import { AppError, errorHandler, notFoundHandler } from './middleware/errorHandler';
import { globalApiLimiter } from './middleware/rateLimit';
import { requestId, REQUEST_ID_HEADER } from './middleware/requestId';
import routes from './routes';

// Create Express application
const app: Application = express();

// Keep nested query filters (Express 5 defaults to the simple parser).
app.set('query parser', 'extended');

// Trust proxy for accurate client IPs behind Docker/nginx
if (config.trustProxy) {
  app.set('trust proxy', 1);
}

// Correlation id first so every later log line / error envelope can carry it
app.use(requestId);

// Security middleware — hardened Helmet defaults.
// API responses are JSON; deny-all CSP still stops a reflected HTML payload.
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  hsts: config.isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));

app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// CORS configuration — explicit allowlist (CORS_ORIGIN, comma separated) only
app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser / same-origin requests without Origin header
    if (!origin) return callback(null, true);
    // Wildcard origins are rejected: credentialed cookies/Authorization must use an allowlist.
    if (config.cors.origin.includes(origin)) {
      return callback(null, true);
    }
    return callback(new AppError(`CORS blocked for origin: ${origin}`, 403, 'CORS_FORBIDDEN'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', REQUEST_ID_HEADER],
  exposedHeaders: [REQUEST_ID_HEADER, 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  maxAge: 600,
}));

// Body parsing middleware — tighter default limit
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
// Express 5 leaves req.body undefined when a request has no body (e.g. a bare POST to
// /calculate/project/:id/all); handlers destructure optional fields from it.
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

app.use('/api', globalApiLimiter);

// Request logging
if (config.isDevelopment) {
  app.use(morgan('dev'));
} else {
  app.use(requestLogger);
}

// Liveness probe — cheap, never touches dependencies (used by Docker / k8s).
// Infrastructure probes intentionally keep a flat shape outside the API envelope.
app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    version: process.env.npm_package_version || '1.0.0',
    ...(config.isProduction ? {} : { environment: config.nodeEnv }),
  });
});

// Readiness probe — verifies dependencies; 503 when the database is unreachable.
app.get('/health/ready', async (req: Request, res: Response) => {
  const [database, redis] = await Promise.all([
    db.healthCheck().catch(() => false),
    cache.healthCheck().catch(() => false),
  ]);
  const ready = database; // Redis is optional (cache only)
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'unavailable',
    timestamp: new Date().toISOString(),
    checks: {
      database: database ? 'up' : 'down',
      redis: redis ? 'up' : 'down',
    },
  });
});

// API routes
app.use('/api', routes);

// 404 handler
app.use(notFoundHandler);

// Error handler
app.use(errorHandler);

export default app;
