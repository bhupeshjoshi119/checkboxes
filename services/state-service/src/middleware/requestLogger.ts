import { Request, Response, NextFunction } from 'express';

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  const requestId = req.headers['x-request-id'] || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  // Add request ID to request object for use in other middleware
  (req as any).requestId = requestId;
  
  // Add request ID to response headers
  res.set('X-Request-ID', requestId as string);

  // Log request start
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} - ${req.ip} - Start`, {
    requestId,
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    contentLength: req.get('Content-Length'),
    contentType: req.get('Content-Type')
  });

  // Override res.json to log response
  const originalJson = res.json;
  res.json = function(body: any) {
    const duration = Date.now() - start;
    
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} - ${req.ip} - ${res.statusCode} - ${duration}ms`, {
      requestId,
      method: req.method,
      url: req.url,
      ip: req.ip,
      statusCode: res.statusCode,
      duration,
      responseSize: JSON.stringify(body).length
    });

    return originalJson.call(this, body);
  };

  // Handle cases where response is sent without json()
  res.on('finish', () => {
    if (!res.headersSent) return;
    
    const duration = Date.now() - start;
    
    // Only log if we haven't already logged via json()
    if (res.statusCode && !res.get('X-Logged')) {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} - ${req.ip} - ${res.statusCode} - ${duration}ms`, {
        requestId,
        method: req.method,
        url: req.url,
        ip: req.ip,
        statusCode: res.statusCode,
        duration
      });
    }
  });

  next();
}