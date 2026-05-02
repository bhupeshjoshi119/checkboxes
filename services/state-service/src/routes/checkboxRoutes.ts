import { Router, Request, Response } from 'express';
import { 
  ApiResponse, 
  CheckboxUpdate, 
  ValidationError,
  RateLimitError,
  isValidCheckboxId,
  isValidCheckboxRange
} from '@million-checkboxes/shared';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

/**
 * GET /api/checkboxes/range
 * Get checkbox states for a range
 */
router.get('/range', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const start = parseInt(req.query.start as string);
    const end = parseInt(req.query.end as string);

    if (isNaN(start) || isNaN(end)) {
      throw new ValidationError('Start and end parameters must be numbers');
    }

    if (!isValidCheckboxRange(start, end)) {
      throw new ValidationError(`Invalid range: ${start}-${end}. Range must be 0-999999 and max 10000 items`);
    }

    // Check rate limits
    const rateLimitResult = await req.rateLimiter.checkRateLimit(
      req.ip || 'unknown',
      { windowMs: 60000, maxRequests: 100, blockDurationMs: 300000, identifier: 'ip' }
    );

    if (!rateLimitResult.allowed) {
      throw new RateLimitError('Rate limit exceeded', rateLimitResult.retryAfter || 300000);
    }

    const result = await req.stateManager.getCheckboxRange(start, end);

    const response: ApiResponse = {
      success: true,
      data: result,
      timestamp: Date.now(),
      requestId
    };

    // Add rate limit headers
    res.set({
      'X-RateLimit-Remaining': rateLimitResult.remaining?.toString() || '0',
      'X-RateLimit-Reset': rateLimitResult.resetTime?.toString() || '0'
    });

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
      requestId
    };

    if (error instanceof ValidationError) {
      res.status(400).json(response);
    } else if (error instanceof RateLimitError) {
      res.status(429)
         .set('Retry-After', Math.ceil(error.retryAfter / 1000).toString())
         .json(response);
    } else {
      console.error('Checkbox range error:', error);
      res.status(500).json(response);
    }
  }
});

/**
 * GET /api/checkboxes/stats
 * Get checkbox statistics
 */
router.get('/stats', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    // Light rate limiting for stats
    const rateLimitResult = await req.rateLimiter.checkRateLimit(
      req.ip || 'unknown',
      { windowMs: 10000, maxRequests: 10, blockDurationMs: 60000, identifier: 'ip' }
    );

    if (!rateLimitResult.allowed) {
      throw new RateLimitError('Rate limit exceeded', rateLimitResult.retryAfter || 60000);
    }

    const stats = await req.stateManager.getStats();

    const response: ApiResponse = {
      success: true,
      data: stats,
      timestamp: Date.now(),
      requestId
    };

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
      requestId
    };

    if (error instanceof RateLimitError) {
      res.status(429)
         .set('Retry-After', Math.ceil(error.retryAfter / 1000).toString())
         .json(response);
    } else {
      console.error('Stats error:', error);
      res.status(500).json(response);
    }
  }
});

/**
 * GET /api/checkboxes/:id
 * Get single checkbox state
 */
router.get('/:id', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const checkboxId = parseInt(req.params.id);

    if (isNaN(checkboxId) || !isValidCheckboxId(checkboxId)) {
      throw new ValidationError(`Invalid checkbox ID: ${req.params.id}`);
    }

    // Check rate limits
    const rateLimitResult = await req.rateLimiter.checkRateLimit(
      req.ip || 'unknown',
      { windowMs: 60000, maxRequests: 200, blockDurationMs: 300000, identifier: 'ip' }
    );

    if (!rateLimitResult.allowed) {
      throw new RateLimitError('Rate limit exceeded', rateLimitResult.retryAfter || 300000);
    }

    const value = await req.stateManager.getCheckbox(checkboxId);

    const response: ApiResponse = {
      success: true,
      data: { checkboxId, value, timestamp: Date.now() },
      timestamp: Date.now(),
      requestId
    };

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
      requestId
    };

    if (error instanceof ValidationError) {
      res.status(400).json(response);
    } else if (error instanceof RateLimitError) {
      res.status(429)
         .set('Retry-After', Math.ceil(error.retryAfter / 1000).toString())
         .json(response);
    } else {
      console.error('Get checkbox error:', error);
      res.status(500).json(response);
    }
  }
});

/**
 * PATCH /api/checkboxes/:id
 * Update single checkbox state
 */
router.patch('/:id', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const checkboxId = parseInt(req.params.id);
    const { value } = req.body;

    if (isNaN(checkboxId) || !isValidCheckboxId(checkboxId)) {
      throw new ValidationError(`Invalid checkbox ID: ${req.params.id}`);
    }

    if (typeof value !== 'boolean') {
      throw new ValidationError('Value must be a boolean');
    }

    // Get user ID (set by auth middleware or default to IP)
    const userId = req.userId || req.ip || 'unknown';

    // Check rate limits with stricter limits for updates
    const rateLimitResult = await req.rateLimiter.checkRateLimit(
      userId,
      { windowMs: 1000, maxRequests: 5, blockDurationMs: 5000, identifier: 'user' }
    );

    if (!rateLimitResult.allowed) {
      throw new RateLimitError('Rate limit exceeded', rateLimitResult.retryAfter || 5000);
    }

    const update = await req.stateManager.setCheckbox(checkboxId, value, userId);

    const response: ApiResponse<CheckboxUpdate> = {
      success: true,
      data: update,
      timestamp: Date.now(),
      requestId
    };

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
      requestId
    };

    if (error instanceof ValidationError) {
      res.status(400).json(response);
    } else if (error instanceof RateLimitError) {
      res.status(429)
         .set('Retry-After', Math.ceil(error.retryAfter / 1000).toString())
         .json(response);
    } else {
      console.error('Update checkbox error:', error);
      res.status(500).json(response);
    }
  }
});

/**
 * POST /api/checkboxes/bulk
 * Bulk update multiple checkboxes
 */
router.post('/bulk', async (req: Request, res: Response) => {
  const requestId = uuidv4();
  
  try {
    const { updates } = req.body;

    if (!Array.isArray(updates)) {
      throw new ValidationError('Updates must be an array');
    }

    if (updates.length === 0) {
      throw new ValidationError('Updates array cannot be empty');
    }

    if (updates.length > 100) {
      throw new ValidationError('Bulk update limited to 100 checkboxes');
    }

    // Validate each update
    for (const update of updates) {
      if (!update.checkboxId || typeof update.value !== 'boolean') {
        throw new ValidationError('Each update must have checkboxId and boolean value');
      }
      
      if (!isValidCheckboxId(update.checkboxId)) {
        throw new ValidationError(`Invalid checkbox ID: ${update.checkboxId}`);
      }
    }

    const userId = req.userId || req.ip || 'unknown';

    // Stricter rate limits for bulk updates
    const rateLimitResult = await req.rateLimiter.checkRateLimit(
      userId,
      { windowMs: 10000, maxRequests: 1, blockDurationMs: 30000, identifier: 'user' }
    );

    if (!rateLimitResult.allowed) {
      throw new RateLimitError('Rate limit exceeded for bulk updates', rateLimitResult.retryAfter || 30000);
    }

    // Add user info to updates
    const processedUpdates: CheckboxUpdate[] = updates.map(update => ({
      ...update,
      userId,
      timestamp: Date.now(),
      isAuthenticated: req.isAuthenticated || false
    }));

    const results = await req.stateManager.bulkUpdateCheckboxes(processedUpdates);

    const response: ApiResponse<CheckboxUpdate[]> = {
      success: true,
      data: results,
      timestamp: Date.now(),
      requestId
    };

    res.json(response);
  } catch (error) {
    const response: ApiResponse = {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: Date.now(),
      requestId
    };

    if (error instanceof ValidationError) {
      res.status(400).json(response);
    } else if (error instanceof RateLimitError) {
      res.status(429)
         .set('Retry-After', Math.ceil(error.retryAfter / 1000).toString())
         .json(response);
    } else {
      console.error('Bulk update error:', error);
      res.status(500).json(response);
    }
  }
});

export { router as checkboxRoutes };