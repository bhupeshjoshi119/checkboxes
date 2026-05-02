import { RedisClientType } from 'redis';
import { 
  RateLimitConfig, 
  RateLimitResult, 
  RateLimitViolation,
  CONSTANTS,
  RateLimitError
} from '@million-checkboxes/shared';

export class RateLimiter {
  private readonly defaultConfigs: RateLimitConfig[] = [
    { ...CONSTANTS.DEFAULT_RATE_LIMITS.API, identifier: 'ip' },
    { ...CONSTANTS.DEFAULT_RATE_LIMITS.WEBSOCKET, identifier: 'user' },
    { ...CONSTANTS.DEFAULT_RATE_LIMITS.CHECKBOX_UPDATE, identifier: 'socket' }
  ];

  constructor(private redis: any) {}

  /**
   * Check if a request is within rate limits
   */
  async checkRateLimit(
    identifier: string, 
    config: RateLimitConfig,
    increment: boolean = true
  ): Promise<RateLimitResult> {
    try {
      const key = this.generateKey(identifier, config);
      const now = Date.now();
      const windowStart = now - config.windowMs;

      // Use Redis sorted set for sliding window
      const pipeline = this.redis.multi();
      
      // Remove expired entries
      pipeline.zRemRangeByScore(key, 0, windowStart);
      
      if (increment) {
        // Add current request
        pipeline.zAdd(key, { score: now, value: `${now}-${Math.random()}` });
      }
      
      // Count requests in current window
      pipeline.zCard(key);
      
      // Set expiration
      pipeline.expire(key, Math.ceil(config.windowMs / 1000) + 1);
      
      const results = await pipeline.exec();
      const requestCount = (results && results[increment ? 2 : 1] && results[increment ? 2 : 1][1] as number) || 0;

      if (requestCount > config.maxRequests) {
        // Check if user is currently blocked
        const blockKey = `${key}:blocked`;
        const isBlocked = await this.redis.exists(blockKey);
        
        if (!isBlocked && increment) {
          // Apply block
          await this.redis.setEx(blockKey, Math.ceil(config.blockDurationMs / 1000), 'blocked');
          
          // Record violation
          await this.recordViolation(identifier, 'rate_limit', requestCount);
        }

        const resetTime = now + config.blockDurationMs;
        
        return {
          allowed: false,
          remaining: 0,
          resetTime,
          retryAfter: config.blockDurationMs
        };
      }

      return {
        allowed: true,
        remaining: Math.max(0, config.maxRequests - requestCount),
        resetTime: now + config.windowMs
      };
    } catch (error) {
      console.error('Rate limit check failed:', error);
      // Fail open - allow request if Redis is down
      return { allowed: true };
    }
  }

  /**
   * Check multiple rate limit configurations
   */
  async checkMultipleRateLimits(
    identifiers: { [key: string]: string },
    configs: RateLimitConfig[] = this.defaultConfigs
  ): Promise<RateLimitResult> {
    try {
      for (const config of configs) {
        const identifier = identifiers[config.identifier];
        if (!identifier) continue;

        const result = await this.checkRateLimit(identifier, config);
        if (!result.allowed) {
          return result;
        }
      }

      return { allowed: true };
    } catch (error) {
      console.error('Multiple rate limit check failed:', error);
      return { allowed: true };
    }
  }

  /**
   * Check if user is currently blocked
   */
  async isBlocked(identifier: string, config: RateLimitConfig): Promise<boolean> {
    try {
      const key = this.generateKey(identifier, config);
      const blockKey = `${key}:blocked`;
      return await this.redis.exists(blockKey) === 1;
    } catch (error) {
      console.error('Block check failed:', error);
      return false;
    }
  }

  /**
   * Get remaining time for block
   */
  async getBlockTimeRemaining(identifier: string, config: RateLimitConfig): Promise<number> {
    try {
      const key = this.generateKey(identifier, config);
      const blockKey = `${key}:blocked`;
      const ttl = await this.redis.ttl(blockKey);
      return Math.max(0, ttl * 1000);
    } catch (error) {
      console.error('Block time check failed:', error);
      return 0;
    }
  }

  /**
   * Manually block a user (admin function)
   */
  async blockUser(
    identifier: string, 
    durationMs: number, 
    reason: string = 'manual_block'
  ): Promise<void> {
    try {
      const blockKey = `${CONSTANTS.REDIS_KEYS.RATE_LIMIT}:${identifier}:manual_block`;
      await this.redis.setEx(blockKey, Math.ceil(durationMs / 1000), reason);
      
      // Record violation
      await this.recordViolation(identifier, 'manual_block', 1);
    } catch (error) {
      console.error('Manual block failed:', error);
      throw new RateLimitError('Failed to block user', durationMs);
    }
  }

  /**
   * Unblock a user (admin function)
   */
  async unblockUser(identifier: string): Promise<void> {
    try {
      const pattern = `${CONSTANTS.REDIS_KEYS.RATE_LIMIT}:${identifier}:*`;
      const keys = await this.redis.keys(pattern);
      
      if (keys.length > 0) {
        await this.redis.del(keys);
      }
    } catch (error) {
      console.error('Unblock user failed:', error);
    }
  }

  /**
   * Get rate limit status for a user
   */
  async getRateLimitStatus(
    identifier: string, 
    configs: RateLimitConfig[] = this.defaultConfigs
  ): Promise<{ [key: string]: RateLimitResult }> {
    const status: { [key: string]: RateLimitResult } = {};

    for (const config of configs) {
      const configKey = `${config.identifier}_${config.windowMs}_${config.maxRequests}`;
      status[configKey] = await this.checkRateLimit(identifier, config, false);
    }

    return status;
  }

  /**
   * Record a rate limit violation
   */
  private async recordViolation(
    identifier: string, 
    violationType: string, 
    count: number
  ): Promise<void> {
    try {
      const violation: RateLimitViolation = {
        userId: identifier,
        identifier,
        violationType: violationType as any,
        timestamp: Date.now(),
        count
      };

      const violationKey = `violations:${identifier}`;
      await this.redis.lPush(violationKey, JSON.stringify(violation));
      
      // Keep only last 100 violations per user
      await this.redis.lTrim(violationKey, 0, 99);
      
      // Set expiration
      await this.redis.expire(violationKey, 86400 * 7); // 7 days
    } catch (error) {
      console.error('Failed to record violation:', error);
    }
  }

  /**
   * Get violation history for a user
   */
  async getViolationHistory(identifier: string, limit: number = 10): Promise<RateLimitViolation[]> {
    try {
      const violationKey = `violations:${identifier}`;
      const violations = await this.redis.lRange(violationKey, 0, limit - 1);
      
      return violations.map((v: string) => JSON.parse(v));
    } catch (error) {
      console.error('Failed to get violation history:', error);
      return [];
    }
  }

  /**
   * Generate Redis key for rate limiting
   */
  private generateKey(identifier: string, config: RateLimitConfig): string {
    return `${CONSTANTS.REDIS_KEYS.RATE_LIMIT}:${identifier}:${config.identifier}:${config.windowMs}`;
  }

  /**
   * Clean up expired rate limit data
   */
  async cleanup(): Promise<void> {
    try {
      const pattern = `${CONSTANTS.REDIS_KEYS.RATE_LIMIT}:*`;
      const keys = await this.redis.keys(pattern);
      
      if (keys.length === 0) return;

      // Check TTL for each key and remove expired ones
      const pipeline = this.redis.multi();
      
      for (const key of keys) {
        const ttl = await this.redis.ttl(key);
        if (ttl === -1) {
          // Key exists but has no expiration, set a default one
          pipeline.expire(key, 3600); // 1 hour
        } else if (ttl === -2) {
          // Key doesn't exist, skip
          continue;
        }
      }
      
      await pipeline.exec();
    } catch (error) {
      console.error('Rate limiter cleanup failed:', error);
    }
  }

  /**
   * Health check for rate limiter
   */
  async healthCheck(): Promise<boolean> {
    try {
      const testKey = `${CONSTANTS.REDIS_KEYS.RATE_LIMIT}:health_check`;
      const testConfig: RateLimitConfig = {
        windowMs: 60000,
        maxRequests: 1,
        blockDurationMs: 1000,
        identifier: 'ip'
      };

      const result = await this.checkRateLimit('health_check', testConfig);
      
      // Clean up test data
      await this.redis.del(this.generateKey('health_check', testConfig));
      
      return result.allowed !== undefined;
    } catch (error) {
      console.error('Rate limiter health check failed:', error);
      return false;
    }
  }
}