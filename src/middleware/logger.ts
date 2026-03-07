import type { Context, Next } from 'hono';

// Custom logger with detailed request/response logging
export async function detailedLogger(c: Context, next: Next) {
  const startTime = Date.now();
  const method = c.req.method;
  const path = c.req.path;
  const requestId = generateRequestId();

  // Log request
  console.log(`\n${getColorMethod(method)} [${requestId}] ${method} ${path}`);
  
  // Log request headers
  console.log('Request Headers:', JSON.stringify(c.req.header(), null, 2));

  // Log request body for POST/PUT/PATCH
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    try {
      const body = await c.req.json();
      console.log('Request Body:', JSON.stringify(body, null, 2));
      // Re-set body for downstream handlers
      c.req.raw = new Request(c.req.raw.url, {
        method: c.req.raw.method,
        headers: c.req.raw.headers,
        body: JSON.stringify(body),
      });
    } catch (e) {
      // Body might not be JSON or already consumed
      try {
        const textBody = await c.req.text();
        if (textBody) {
          console.log('Request Body (text):', textBody);
        }
      } catch (e2) {
        // Ignore if body is empty or already consumed
      }
    }
  }

  try {
    await next();

    // Log response
    const duration = Date.now() - startTime;
    const status = c.res.status;
    
    console.log(`${getColorStatus(status)} [${requestId}] ${method} ${path} - ${status} (${duration}ms)`);

    // Log response body for errors or detailed logging
    if (status >= 400 || process.env.LOG_LEVEL === 'debug') {
      try {
        const responseBody = await c.res.clone().json();
        console.log('Response Body:', JSON.stringify(responseBody, null, 2));
      } catch (e) {
        try {
          const responseText = await c.res.clone().text();
          if (responseText) {
            console.log('Response Body (text):', responseText);
          }
        } catch (e2) {
          // Ignore
        }
      }
    }
  } catch (error: any) {
    const duration = Date.now() - startTime;
    
    console.error(`\x1b[31m[ERROR]\x1b[0m [${requestId}] ${method} ${path} - ${error.message} (${duration}ms)`);
    
    // Log stack trace
    if (error.stack) {
      console.error('Stack Trace:', error.stack);
    }
    
    // Log request details for debugging
    console.error('Request Details:', {
      method,
      path,
      headers: c.req.header(),
      query: c.req.query(),
      params: c.req.param(),
    });

    throw error;
  }
}

// Generate unique request ID
function generateRequestId(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Colorize HTTP method
function getColorMethod(method: string): string {
  const colors: Record<string, string> = {
    GET: '\x1b[32m',    // Green
    POST: '\x1b[34m',   // Blue
    PUT: '\x1b[33m',    // Yellow
    PATCH: '\x1b[33m',  // Yellow
    DELETE: '\x1b[31m', // Red
  };
  const reset = '\x1b[0m';
  return `${colors[method] || '\x1b[37m'}${method}${reset}`;
}

// Colorize status code
function getColorStatus(status: number): string {
  if (status >= 500) return '\x1b[31m';    // Red
  if (status >= 400) return '\x1b[33m';    // Yellow
  if (status >= 300) return '\x1b[36m';    // Cyan
  if (status >= 200) return '\x1b[32m';    // Green
  return '\x1b[37m';                        // White
}
