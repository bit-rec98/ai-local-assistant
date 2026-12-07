import express, { type Express } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { validateMessages } from './validation.ts';
import { streamWithFallback } from './llm.ts';
import type { AppConfig, FetchLike, ProviderError } from './types.ts';
import { createOriginMatcher, forLog } from './origins.ts';

interface AppOptions {
  fetchImpl?: FetchLike;
  retryDelayMs?: number;
}

function errorResponse(status: number | undefined): { status: number; message: string } {
  switch (status) {
    case 429:
      return { status: 429, message: 'The AI provider is rate limiting requests. Try again in a moment.' };
    case 503:
      return { status: 503, message: 'The AI model is busy right now. Please try again in a few seconds.' };
    default:
      return { status: 502, message: 'The AI provider returned an error. Please try again.' };
  }
}

export function createApp(config: AppConfig, { fetchImpl = fetch, retryDelayMs }: AppOptions = {}): Express {
  const app = express();

  // Render, Railway etc. sit behind one proxy hop; needed for correct client IPs in rate limiting.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // One line per request so the hosting logs show what actually reached the server.
  // Successful health checks are skipped: the platform polls them constantly.
  app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      if (req.path === '/api/health' && res.statusCode < 400) return;
      const ms = Math.round(performance.now() - start);
      const origin = req.headers.origin ? ` origin=${forLog(req.headers.origin)}` : '';
      console.log(`[http] ${req.method} ${forLog(req.path, 200)} ${res.statusCode} ${ms}ms${origin}`);
    });
    next();
  });

  const origins = createOriginMatcher(config.allowedOrigins);
  // Remember which blocked origins were already logged, bounded so that requests with endless
  // made-up Origin headers cannot grow memory.
  const MAX_WARNED_ORIGINS = 100;
  const warnedOrigins = new Set<string>();

  // Reject browser requests from unknown origins explicitly. Without this, the cors package
  // silently skips them and a preflight falls through to a 404, which hides the real cause.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    // Non-browser clients (curl, Render health checks) send no Origin header.
    if (!origin || origins.isAllowed(origin)) return next();

    if (!warnedOrigins.has(origin) && warnedOrigins.size < MAX_WARNED_ORIGINS) {
      warnedOrigins.add(origin);
      console.warn(
        `[cors] Blocked origin ${forLog(origin)}. Allowed: ${origins.entries.join(', ') || '(none)'}. ` +
          'Add it to ALLOWED_ORIGINS if it is your frontend.',
      );
    }
    res.status(403).json({ error: 'Origin not allowed' });
  });

  // The gate above already rejected unknown origins; checking again here keeps CORS closed even
  // if the middleware order changes later.
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.isAllowed(origin)),
      methods: ['GET', 'POST'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', provider: config.provider, model: config.model });
  });

  const chatLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.rateLimitPerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down.' },
  });

  app.post('/api/chat', chatLimiter, async (req, res) => {
    const result = validateMessages(req.body?.messages);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (!config.apiKey) {
      res.status(503).json({ error: 'The AI provider is not configured on the server.' });
      return;
    }

    const controller = new AbortController();
    res.on('close', () => controller.abort());

    let started = false;
    const startStream = () => {
      if (started) return;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      started = true;
    };

    try {
      for await (const delta of streamWithFallback({
        config,
        messages: result.messages,
        signal: controller.signal,
        fetchImpl,
        retryDelayMs,
      })) {
        startStream();
        res.write(`data: ${JSON.stringify({ delta })}\n\n`);
      }
      startStream();
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      if (controller.signal.aborted) return; // client went away
      const { message: detailMsg, detail, status } = err as ProviderError;
      console.error('[chat]', detailMsg, detail ?? '');
      const { status: httpStatus, message } = errorResponse(status);
      if (!started) {
        res.status(httpStatus).json({ error: message });
      } else {
        res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
