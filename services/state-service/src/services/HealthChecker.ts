import { RedisClientType } from 'redis';
import { HealthCheckResult } from '@million-checkboxes/shared';

export class HealthChecker {
  private startTime: number = Date.now();

  constructor(private redis: any) {}

  /**
   * Perform comprehensive health check
   */
  async checkHealth(): Promise<HealthCheckResult> {
    const timestamp = new Date().toISOString();
    const uptime = (Date.now() - this.startTime) / 1000;

    try {
      const checks = await Promise.allSettled([
        this.checkRedis(),
        this.checkMemory(),
        this.checkDisk()
      ]);

      const redisHealthy = checks[0].status === 'fulfilled' && checks[0].value;
      const memoryHealthy = checks[1].status === 'fulfilled' && checks[1].value;
      const diskHealthy = checks[2].status === 'fulfilled' && checks[2].value;

      const overallStatus = redisHealthy && memoryHealthy && diskHealthy 
        ? 'healthy' 
        : redisHealthy 
          ? 'degraded' 
          : 'unhealthy';

      return {
        status: overallStatus,
        timestamp,
        uptime,
        version: process.env.npm_package_version || '1.0.0',
        checks: {
          redis: redisHealthy
        },
        memory: process.memoryUsage()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        timestamp,
        uptime,
        version: process.env.npm_package_version || '1.0.0',
        checks: {
          redis: false
        },
        memory: process.memoryUsage()
      };
    }
  }

  /**
   * Check Redis connectivity and performance
   */
  private async checkRedis(): Promise<boolean> {
    try {
      const start = Date.now();
      
      // Test basic connectivity
      const pingResult = await this.redis.ping();
      if (pingResult !== 'PONG') {
        return false;
      }

      // Test read/write operations
      const testKey = 'health_check_test';
      const testValue = `test_${Date.now()}`;
      
      await this.redis.set(testKey, testValue, { EX: 10 });
      const retrievedValue = await this.redis.get(testKey);
      await this.redis.del(testKey);

      if (retrievedValue !== testValue) {
        return false;
      }

      // Check operation latency
      const latency = Date.now() - start;
      if (latency > 1000) { // 1 second threshold
        console.warn(`Redis operation latency high: ${latency}ms`);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Redis health check failed:', error);
      return false;
    }
  }

  /**
   * Check memory usage
   */
  private async checkMemory(): Promise<boolean> {
    try {
      const memUsage = process.memoryUsage();
      const totalMemory = memUsage.heapTotal + memUsage.external;
      const maxMemory = 1024 * 1024 * 1024; // 1GB threshold

      if (totalMemory > maxMemory) {
        console.warn(`High memory usage: ${Math.round(totalMemory / 1024 / 1024)}MB`);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Memory health check failed:', error);
      return false;
    }
  }

  /**
   * Check disk space (basic check)
   */
  private async checkDisk(): Promise<boolean> {
    try {
      // Basic disk check - in production, you'd want more sophisticated monitoring
      const fs = require('fs').promises;
      const stats = await fs.stat('.');
      return true; // If we can stat the current directory, disk is accessible
    } catch (error) {
      console.error('Disk health check failed:', error);
      return false;
    }
  }

  /**
   * Get detailed system metrics
   */
  async getMetrics(): Promise<any> {
    try {
      const memUsage = process.memoryUsage();
      const cpuUsage = process.cpuUsage();
      
      // Redis info
      let redisInfo = {};
      try {
        const info = await this.redis.info();
        redisInfo = this.parseRedisInfo(info);
      } catch (error) {
        console.error('Failed to get Redis info:', error);
      }

      return {
        process: {
          pid: process.pid,
          uptime: process.uptime(),
          memory: memUsage,
          cpu: cpuUsage,
          version: process.version,
          platform: process.platform,
          arch: process.arch
        },
        redis: redisInfo,
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('Failed to get metrics:', error);
      return {
        error: 'Failed to collect metrics',
        timestamp: Date.now()
      };
    }
  }

  /**
   * Parse Redis INFO command output
   */
  private parseRedisInfo(info: string): any {
    const parsed: any = {};
    const lines = info.split('\r\n');

    let currentSection = '';
    for (const line of lines) {
      if (line.startsWith('#')) {
        currentSection = line.substring(2).toLowerCase();
        parsed[currentSection] = {};
      } else if (line.includes(':')) {
        const [key, value] = line.split(':');
        if (currentSection) {
          parsed[currentSection][key] = isNaN(Number(value)) ? value : Number(value);
        }
      }
    }

    return parsed;
  }

  /**
   * Simple readiness check
   */
  async isReady(): Promise<boolean> {
    try {
      return await this.checkRedis();
    } catch (error) {
      return false;
    }
  }

  /**
   * Simple liveness check
   */
  async isAlive(): Promise<boolean> {
    try {
      // Basic process health check
      return process.uptime() > 0;
    } catch (error) {
      return false;
    }
  }
}