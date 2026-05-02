import { RedisClientType } from 'redis';
import { 
  CheckboxUpdate, 
  CheckboxRange, 
  CheckboxStats, 
  CONSTANTS,
  CheckboxError,
  ValidationError,
  isValidCheckboxId,
  isValidCheckboxRange
} from '@million-checkboxes/shared';

export class CheckboxStateManager {
  private readonly CHUNK_SIZE = CONSTANTS.CHUNK_SIZE;
  private readonly MAX_CHECKBOXES = CONSTANTS.MAX_CHECKBOXES;

  constructor(private redis: any) {}

  /**
   * Initialize checkbox state in Redis if not exists
   */
  async initializeState(): Promise<void> {
    try {
      const totalChunks = Math.ceil(this.MAX_CHECKBOXES / this.CHUNK_SIZE);
      
      // Check if state is already initialized
      const keys = [];
      for (let i = 0; i < Math.min(10, totalChunks); i++) {
        keys.push(`${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${i}`);
      }
      const existingChunks = await this.redis.exists(keys);

      if (existingChunks === 0) {
        console.log('Initializing checkbox state...');
        
        // Initialize chunks in batches to avoid memory issues
        const batchSize = 100;
        for (let i = 0; i < totalChunks; i += batchSize) {
          const pipeline = this.redis.multi();
          
          for (let j = i; j < Math.min(i + batchSize, totalChunks); j++) {
            const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${j}`;
            // Initialize with all checkboxes unchecked (empty bit string)
            pipeline.set(chunkKey, '');
          }
          
          await pipeline.exec();
          console.log(`Initialized chunks ${i} to ${Math.min(i + batchSize - 1, totalChunks - 1)}`);
        }
        
        // Initialize stats
        await this.updateStats();
        console.log('Checkbox state initialization complete');
      }
    } catch (error) {
      throw new CheckboxError('Failed to initialize checkbox state', 'INIT_ERROR', 500, error);
    }
  }

  /**
   * Get checkbox state for a specific ID
   */
  async getCheckbox(checkboxId: number): Promise<boolean> {
    if (!isValidCheckboxId(checkboxId)) {
      throw new ValidationError(`Invalid checkbox ID: ${checkboxId}`, 'checkboxId');
    }

    try {
      const chunkId = Math.floor(checkboxId / this.CHUNK_SIZE);
      const bitPosition = checkboxId % this.CHUNK_SIZE;
      const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${chunkId}`;

      const result = await this.redis.getBit(chunkKey, bitPosition);
      return result === 1;
    } catch (error) {
      throw new CheckboxError(`Failed to get checkbox ${checkboxId}`, 'GET_ERROR', 500, error);
    }
  }

  /**
   * Set checkbox state for a specific ID
   */
  async setCheckbox(checkboxId: number, value: boolean, userId: string): Promise<CheckboxUpdate> {
    if (!isValidCheckboxId(checkboxId)) {
      throw new ValidationError(`Invalid checkbox ID: ${checkboxId}`, 'checkboxId');
    }

    try {
      const chunkId = Math.floor(checkboxId / this.CHUNK_SIZE);
      const bitPosition = checkboxId % this.CHUNK_SIZE;
      const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${chunkId}`;

      // Get previous value for change detection
      const previousValue = await this.redis.getBit(chunkKey, bitPosition) === 1;
      
      // Only update if value actually changed
      if (previousValue !== value) {
        await this.redis.setBit(chunkKey, bitPosition, value ? 1 : 0);
        
        // Update stats asynchronously
        this.updateStatsAsync(value ? 1 : -1);
      }

      const update: CheckboxUpdate = {
        checkboxId,
        value,
        userId,
        timestamp: Date.now(),
        isAuthenticated: true // This will be set by auth middleware
      };

      return update;
    } catch (error) {
      throw new CheckboxError(`Failed to set checkbox ${checkboxId}`, 'SET_ERROR', 500, error);
    }
  }

  /**
   * Get checkbox states for a range
   */
  async getCheckboxRange(start: number, end: number): Promise<CheckboxRange> {
    if (!isValidCheckboxRange(start, end)) {
      throw new ValidationError(`Invalid checkbox range: ${start}-${end}`, 'range');
    }

    try {
      const checkboxes: boolean[] = [];
      const startChunk = Math.floor(start / this.CHUNK_SIZE);
      const endChunk = Math.floor(end / this.CHUNK_SIZE);

      // Handle single chunk case
      if (startChunk === endChunk) {
        const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${startChunk}`;
        const startBit = start % this.CHUNK_SIZE;
        const endBit = end % this.CHUNK_SIZE;

        for (let bit = startBit; bit <= endBit; bit++) {
          const value = await this.redis.getBit(chunkKey, bit);
          checkboxes.push(value === 1);
        }
      } else {
        // Handle multiple chunks
        for (let chunkId = startChunk; chunkId <= endChunk; chunkId++) {
          const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${chunkId}`;
          
          let startBit = 0;
          let endBit = this.CHUNK_SIZE - 1;
          
          if (chunkId === startChunk) {
            startBit = start % this.CHUNK_SIZE;
          }
          if (chunkId === endChunk) {
            endBit = end % this.CHUNK_SIZE;
          }

          for (let bit = startBit; bit <= endBit; bit++) {
            const value = await this.redis.getBit(chunkKey, bit);
            checkboxes.push(value === 1);
          }
        }
      }

      return {
        start,
        end,
        checkboxes,
        timestamp: Date.now()
      };
    } catch (error) {
      throw new CheckboxError(`Failed to get checkbox range ${start}-${end}`, 'RANGE_ERROR', 500, error);
    }
  }

  /**
   * Bulk update multiple checkboxes
   */
  async bulkUpdateCheckboxes(updates: CheckboxUpdate[]): Promise<CheckboxUpdate[]> {
    if (updates.length === 0) {
      return [];
    }

    if (updates.length > 1000) {
      throw new ValidationError('Bulk update limited to 1000 checkboxes', 'updates');
    }

    try {
      const pipeline = this.redis.multi();
      const processedUpdates: CheckboxUpdate[] = [];
      let statsChange = 0;

      // Group updates by chunk for efficiency
      const chunkUpdates = new Map<number, Array<{ bit: number; value: boolean; update: CheckboxUpdate }>>();

      for (const update of updates) {
        if (!isValidCheckboxId(update.checkboxId)) {
          throw new ValidationError(`Invalid checkbox ID in bulk update: ${update.checkboxId}`, 'checkboxId');
        }

        const chunkId = Math.floor(update.checkboxId / this.CHUNK_SIZE);
        const bitPosition = update.checkboxId % this.CHUNK_SIZE;

        if (!chunkUpdates.has(chunkId)) {
          chunkUpdates.set(chunkId, []);
        }

        chunkUpdates.get(chunkId)!.push({
          bit: bitPosition,
          value: update.value,
          update: { ...update, timestamp: Date.now() }
        });
      }

      // Execute updates
      for (const [chunkId, updates] of chunkUpdates) {
        const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${chunkId}`;
        
        for (const { bit, value, update } of updates) {
          // Get previous value for stats
          const prevValue = await this.redis.getBit(chunkKey, bit) === 1;
          
          if (prevValue !== value) {
            pipeline.setBit(chunkKey, bit, value ? 1 : 0);
            statsChange += value ? 1 : -1;
          }
          
          processedUpdates.push(update);
        }
      }

      await pipeline.exec();

      // Update stats if there were changes
      if (statsChange !== 0) {
        this.updateStatsAsync(statsChange);
      }

      return processedUpdates;
    } catch (error) {
      throw new CheckboxError('Failed to bulk update checkboxes', 'BULK_UPDATE_ERROR', 500, error);
    }
  }

  /**
   * Get checkbox statistics
   */
  async getStats(): Promise<CheckboxStats> {
    try {
      const statsKey = `${CONSTANTS.REDIS_KEYS.STATS}:global`;
      const stats = await this.redis.hGetAll(statsKey);

      if (Object.keys(stats).length === 0) {
        // Calculate stats if not cached
        return await this.calculateStats();
      }

      return {
        totalCheckboxes: parseInt(stats.totalCheckboxes) || this.MAX_CHECKBOXES,
        checkedCount: parseInt(stats.checkedCount) || 0,
        uncheckedCount: parseInt(stats.uncheckedCount) || this.MAX_CHECKBOXES,
        activeUsers: parseInt(stats.activeUsers) || 0,
        lastUpdate: parseInt(stats.lastUpdate) || Date.now()
      };
    } catch (error) {
      throw new CheckboxError('Failed to get stats', 'STATS_ERROR', 500, error);
    }
  }

  /**
   * Calculate checkbox statistics by counting bits
   */
  private async calculateStats(): Promise<CheckboxStats> {
    try {
      const totalChunks = Math.ceil(this.MAX_CHECKBOXES / this.CHUNK_SIZE);
      let checkedCount = 0;

      // Count checked checkboxes across all chunks
      for (let chunkId = 0; chunkId < totalChunks; chunkId++) {
        const chunkKey = `${CONSTANTS.REDIS_KEYS.CHECKBOXES}:${chunkId}`;
        
        // Use BITCOUNT to efficiently count set bits
        const chunkCheckedCount = await this.redis.bitCount(chunkKey);
        checkedCount += chunkCheckedCount;
      }

      const stats: CheckboxStats = {
        totalCheckboxes: this.MAX_CHECKBOXES,
        checkedCount,
        uncheckedCount: this.MAX_CHECKBOXES - checkedCount,
        activeUsers: 0, // This will be updated by WebSocket service
        lastUpdate: Date.now()
      };

      // Cache the calculated stats
      await this.updateStats(stats);

      return stats;
    } catch (error) {
      throw new CheckboxError('Failed to calculate stats', 'CALC_STATS_ERROR', 500, error);
    }
  }

  /**
   * Update cached statistics
   */
  private async updateStats(stats?: CheckboxStats): Promise<void> {
    try {
      const statsKey = `${CONSTANTS.REDIS_KEYS.STATS}:global`;
      
      if (stats) {
        await this.redis.hSet(statsKey, {
          totalCheckboxes: stats.totalCheckboxes.toString(),
          checkedCount: stats.checkedCount.toString(),
          uncheckedCount: stats.uncheckedCount.toString(),
          activeUsers: stats.activeUsers.toString(),
          lastUpdate: stats.lastUpdate.toString()
        });
      } else {
        // Just update the timestamp
        await this.redis.hSet(statsKey, 'lastUpdate', Date.now().toString());
      }

      // Set expiration to prevent stale data
      await this.redis.expire(statsKey, 3600); // 1 hour
    } catch (error) {
      console.error('Failed to update stats:', error);
    }
  }

  /**
   * Update statistics asynchronously (fire and forget)
   */
  private updateStatsAsync(change: number): void {
    setImmediate(async () => {
      try {
        const statsKey = `${CONSTANTS.REDIS_KEYS.STATS}:global`;
        const pipeline = this.redis.multi();
        
        pipeline.hIncrBy(statsKey, 'checkedCount', change);
        pipeline.hIncrBy(statsKey, 'uncheckedCount', -change);
        pipeline.hSet(statsKey, 'lastUpdate', Date.now().toString());
        pipeline.expire(statsKey, 3600);
        
        await pipeline.exec();
      } catch (error) {
        console.error('Failed to update stats asynchronously:', error);
      }
    });
  }

  /**
   * Health check for the state manager
   */
  async healthCheck(): Promise<boolean> {
    try {
      // Test Redis connectivity
      await this.redis.ping();
      
      // Test a simple operation
      const testKey = 'health_check_test';
      await this.redis.set(testKey, 'ok', { EX: 10 });
      const result = await this.redis.get(testKey);
      await this.redis.del(testKey);
      
      return result === 'ok';
    } catch (error) {
      console.error('State manager health check failed:', error);
      return false;
    }
  }
}