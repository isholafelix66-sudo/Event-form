import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from './_app.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default function handler(
  req: IncomingMessage & { body?: any; _body?: boolean },
  res: ServerResponse
) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }
    if (req.body !== undefined && req._body === undefined) {
      if (typeof req.body === 'string') {
        try {
          req.body = req.body.trim() ? JSON.parse(req.body) : {};
        } catch {
          // Leave string body as-is; route validation will handle it cleanly
        }
      }
      req._body = true;
    }
    return cachedApp(req as any, res as any);
  } catch (err: any) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          error: err?.message || 'Serverless API handler error.',
        })
      );
    }
  }
}
