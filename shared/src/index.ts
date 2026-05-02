// Core Types
export interface CheckboxUpdate {
  checkboxId: number;
  value: boolean;
  userId: string;
  timestamp: number;
  isAuthenticated: boolean;
}

export interface CheckboxRange {
  start: number;
  end: number;
  checkboxes: boolean[];
  timestamp: number;
}

export interface CheckboxStats {
  totalCheckboxes: number;
  checkedCount: number;
  uncheckedCount: number;
  activeUsers: number;
  lastUpdate: number;
}

// User Types
export interface User {
  id: string;
  email?: string;
  name?: string;
  avatar?: string;
  provider?: 'google' | 'github' | 'auth0';
  isAuthenticated: boolean;
  createdAt: number;
}

export interface AnonymousUser {
  id: string;
  ipAddress: string;
  isAuthenticated: false;
  createdAt: number;
}

export type UserSession = User | AnonymousUser;

// Authentication Types
export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

export interface OAuthProvider {
  name: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
}

// WebSocket Message Types
export type WebSocketMessageType = 
  | 'checkbox_update'
  | 'bulk_sync' 
  | 'user_count'
  | 'system_message'
  | 'rate_limit_exceeded'
  | 'movie_booked'
  | 'connection_status'
  | 'error';

export interface WebSocketMessage<T = any> {
  type: WebSocketMessageType;
  payload: T;
  timestamp: number;
  userId?: string;
  messageId: string;
}

// Rate Limiting Types
export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  blockDurationMs: number;
  identifier: 'ip' | 'user' | 'socket';
}

export interface RateLimitResult {
  allowed: boolean;
  remaining?: number;
  resetTime?: number;
  retryAfter?: number;
}

export interface RateLimitViolation {
  userId: string;
  identifier: string;
  violationType: 'rate_limit' | 'movie_booking';
  timestamp: number;
  count: number;
}

// Movie Booking Types
export interface MovieBookingState {
  userId: string;
  isBooked: boolean;
  firstInteractionAt: number;
  canUncheck: boolean;
  isAuthenticated: boolean;
}

// API Response Types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: number;
  requestId: string;
}

export interface HealthCheckResult {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: string;
  uptime: number;
  version: string;
  checks: {
    redis: boolean;
    database?: boolean;
    external?: boolean;
  };
  memory?: NodeJS.MemoryUsage;
  connections?: number;
}

// Service Communication Types
export interface ServiceRequest<T = any> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: T;
  headers?: Record<string, string>;
  userId?: string;
  requestId: string;
}

export interface ServiceResponse<T = any> {
  status: number;
  data?: T;
  error?: string;
  headers?: Record<string, string>;
}

// Redis Pub/Sub Types
export interface PubSubMessage<T = any> {
  channel: string;
  type: string;
  payload: T;
  timestamp: number;
  instanceId: string;
  messageId: string;
}

// Configuration Types
export interface ServiceConfig {
  port: number;
  host: string;
  redis: {
    url: string;
    maxRetries: number;
    retryDelayOnFailover: number;
  };
  cors: {
    origin: string[];
    credentials: boolean;
  };
  rateLimit: RateLimitConfig[];
}

// Error Types
export class CheckboxError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public details?: any
  ) {
    super(message);
    this.name = 'CheckboxError';
  }
}

export class RateLimitError extends CheckboxError {
  constructor(message: string, public retryAfter: number) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429);
  }
}

export class AuthenticationError extends CheckboxError {
  constructor(message: string) {
    super(message, 'AUTHENTICATION_FAILED', 401);
  }
}

export class ValidationError extends CheckboxError {
  constructor(message: string, public field?: string) {
    super(message, 'VALIDATION_ERROR', 400);
  }
}

// Utility Types
export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasNext: boolean;
  hasPrev: boolean;
}

// Constants
export const CONSTANTS = {
  MAX_CHECKBOXES: 1_000_000,
  CHUNK_SIZE: 1000,
  MAX_WEBSOCKET_CONNECTIONS: 10_000,
  DEFAULT_RATE_LIMITS: {
    API: { windowMs: 60000, maxRequests: 100, blockDurationMs: 300000 },
    WEBSOCKET: { windowMs: 1000, maxRequests: 10, blockDurationMs: 5000 },
    CHECKBOX_UPDATE: { windowMs: 100, maxRequests: 1, blockDurationMs: 1000 }
  },
  REDIS_KEYS: {
    CHECKBOXES: 'checkboxes',
    USER_BOOKING: 'user_booking',
    RATE_LIMIT: 'rate_limit',
    CONNECTIONS: 'connections',
    STATS: 'stats'
  },
  PUBSUB_CHANNELS: {
    CHECKBOX_UPDATES: 'checkbox_updates',
    USER_EVENTS: 'user_events',
    SYSTEM_EVENTS: 'system_events'
  }
} as const;

// Type Guards
export function isUser(session: UserSession): session is User {
  return session.isAuthenticated === true;
}

export function isAnonymousUser(session: UserSession): session is AnonymousUser {
  return session.isAuthenticated === false;
}

export function isValidCheckboxId(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id < CONSTANTS.MAX_CHECKBOXES;
}

export function isValidCheckboxRange(start: number, end: number): boolean {
  return (
    isValidCheckboxId(start) &&
    isValidCheckboxId(end) &&
    start <= end &&
    (end - start) <= 10000 // Limit range size for performance
  );
}