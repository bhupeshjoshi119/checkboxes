import { Router, Request, Response } from 'express';
import { ApiResponse } from '@million-checkboxes/shared';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

/**
 * GET /health
 * Comprehensive health check
 */
router.get('/', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const health = await req.healthChecker.checkHealth();
    
    const response: ApiResponse = {
      success: health.status !== 'unhealthy',
      data: health,
      timestamp: Date.now(),
      requestId
    };

    const statusCode = health.status === 'healthy' ? 200 : 
                      health.status === 'degraded' ? 200 : 503;

    res.status(statusCode).json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Health check failed',
      timestamp: Date.now(),
      requestId
    };

    res.status(503).json(response);
  }
});

/**
 * GET /health/ready
 * Readiness probe for Kubernetes
 */
router.get('/ready', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const isReady = await req.healthChecker.isReady();
    
    const response: ApiResponse = {
      success: isReady,
      data: { ready: isReady, timestamp: Date.now() },
      timestamp: Date.now(),
      requestId
    };

    res.status(isReady ? 200 : 503).json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: 'Readiness check failed',
      timestamp: Date.now(),
      requestId
    };

    res.status(503).json(response);
  }
});

/**
 * GET /health/live
 * Liveness probe for Kubernetes
 */
router.get('/live', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const isAlive = await req.healthChecker.isAlive();
    
    const response: ApiResponse = {
      success: isAlive,
      data: { alive: isAlive, timestamp: Date.now() },
      timestamp: Date.now(),
      requestId
    };

    res.status(isAlive ? 200 : 503).json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: 'Liveness check failed',
      timestamp: Date.now(),
      requestId
    };

    res.status(503).json(response);
  }
});

/**
 * GET /health/metrics
 * Detailed system metrics
 */
router.get('/metrics', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const metrics = await req.healthChecker.getMetrics();
    
    const response: ApiResponse = {
      success: true,
      data: metrics,
      timestamp: Date.now(),
      requestId
    };

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Metrics collection failed',
      timestamp: Date.now(),
      requestId
    };

    res.status(500).json(response);
  }
});

export { router as healthRoutes };