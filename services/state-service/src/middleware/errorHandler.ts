import { Request, Response, NextFunction } from 'express';
import { 
  CheckboxError, 
  ValidationError, 
  RateLimitError, 
  AuthenticationError,
  ApiResponse 
} from '@million-checkboxes/shared';
import { v4 as uuidv4 } from 'uuid';

export function errorHandler(
  error: Error, 
  req: Request, 
  res: Response, 
  next: NextFunction
): void {
  const requestId = uuidv4();
  
  // Log error details
  console.error('Error occurred:', {
    requestId,
    error: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    timestamp: new Date().toISOString()
  });

  let statusCode = 500;
  let errorMessage = 'Internal server error';
  let errorCode = 'INTERNAL_ERROR';

  // Handle specific error types
  if (error instanceof ValidationError) {
    statusCode = 400;
    errorMessage = error.message;
    errorCode = error.code;
  } else if (error instanceof RateLimitError) {
    statusCode = 429;
    errorMessage = error.message;
    errorCode = error.code;
    res.set('Retry-After', Math.ceil(error.retryAfter / 1000).toString());
  } else if (error instanceof AuthenticationError) {
    statusCode = 401;
    errorMessage = error.message;
    errorCode = error.code;
  } else if (error instanceof CheckboxError) {
    statusCode = error.statusCode;
    errorMessage = error.message;
    errorCode = error.code;
  }

  // Don't expose internal errors in production
  if (process.env.NODE_ENV === 'production' && statusCode === 500) {
    errorMessage = 'Internal server error';
  }

  const response: ApiResponse = {
    success: false,
    error: errorMessage,
    timestamp: Date.now(),
    requestId
  };

  // Add error code for debugging
  if (process.env.NODE_ENV !== 'production') {
    (response as any).errorCode = errorCode;
    (response as any).errorDetails = error instanceof CheckboxError ? error.details : undefined;
  }

  res.status(statusCode).json(response);
}