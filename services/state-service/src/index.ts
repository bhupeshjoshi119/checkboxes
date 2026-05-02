import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { createClient } from 'redis';
import { CheckboxStateManager } from './services/CheckboxStateManager';
import { RateLimiter } from './services/RateLimiter';
import { HealthChecker } from './services/HealthChecker';
import { checkboxRoutes } from './routes/checkboxRoutes';
import { healthRoutes } from './routes/healthRoutes';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { CONSTANTS } from '@million-checkboxes/shared';

const app = express();
const PORT = process.env.PORT || 3002;
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

async function startServer() {
  try {
    // Initialize Redis client
    const redis = createClient({ url: REDIS_URL });
    
    redis.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });
    
    redis.on('connect', () => {
      console.log('Connected to Redis');
    });
    
    await redis.connect();

    // Initialize services
    const stateManager = new CheckboxStateManager(redis);
    const rateLimiter = new RateLimiter(redis);
    const healthChecker = new HealthChecker(redis);

    // Initialize checkbox state if needed
    await stateManager.initializeState();

    // Middleware
    app.use(helmet());
    app.use(compression());
    app.use(cors({
      origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:5173'],
      credentials: true
    }));
    app.use(express.json({ limit: '10mb' }));
    app.use(requestLogger);

    // Attach services to request object
    app.use((req, res, next) => {
      req.stateManager = stateManager;
      req.rateLimiter = rateLimiter;
      req.healthChecker = healthChecker;
      next();
    });

    // Routes
    app.use('/api/checkboxes', checkboxRoutes);
    app.use('/health', healthRoutes);

    // Error handling
    app.use(errorHandler);

    // Start server
    app.listen(PORT, () => {
      console.log(`State Service running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`Redis URL: ${REDIS_URL}`);
    });

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      console.log('SIGTERM received, shutting down gracefully');
      await redis.quit();
      process.exit(0);
    });

    process.on('SIGINT', async () => {
      console.log('SIGINT received, shutting down gracefully');
      await redis.quit();
      process.exit(0);
    });

  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Extend Express Request interface
declare global {
  namespace Express {
    interface Request {
      stateManager: CheckboxStateManager;
      rateLimiter: RateLimiter;
      healthChecker: HealthChecker;
      userId?: string;
      isAuthenticated?: boolean;
    }
  }
}

startServer();