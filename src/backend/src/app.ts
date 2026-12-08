import express, { type Express, type RequestHandler } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { validateMessages } from './validation.ts';
import { streamWithFallback } from './llm.ts';
import type { AppConfig, AuthUser, FetchLike, ProviderError, QuotaStore } from './types.ts';
import { AuthError, bearerToken, createSupabaseVerifier, type TokenVerifier } from './auth.ts';
import { createMemoryQuotaStore, createSupabaseQuotaStore } from './quota.ts';
import { authConfigIssues } from './config.ts';
import { createOriginMatcher, forLog } from './origins.ts';

interface AppOptions {
  /** fetch used for LLM provider calls. */
  fetchImpl?: FetchLike;
  retryDelayMs?: number;
  /** Overrides for tests; by default built from config.auth. */
  verifyToken?: TokenVerifier;
  quotaStore?: QuotaStore;
}

const DEV_USER: AuthUser = { id: '00000000-0000-0000-0000-000000000000', email: 'dev@localhost' };

/** True when auth is enforced and has everything it needs. */
export function authReady(config: AppConfig): boolean {
  return authConfigIssues(config.auth).length === 0;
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

export function createApp(config: AppConfig, options: AppOptions = {}): Express {
  const { fetchImpl = fetch, retryDelayMs } = options;
  const app = express();

  const verifyToken =
    options.verifyToken ?? (config.auth.supabaseUrl ? createSupabaseVerifier(config.auth) : undefined);
  const quotaStore =
    options.quotaStore ??
    (config.auth.disabled
      ? createMemoryQuotaStore(config.auth)
      : config.auth.supabaseUrl && config.auth.supabaseSecretKey
        ? createSupabaseQuotaStore(config.auth)
        : undefined);

  /**
   * Requires a valid Supabase session. Fails closed: if auth is not configured, the chat is refused
   * rather than left open. AUTH_DISABLED=true is an explicit opt-out for local development.
   */
  const requireUser: RequestHandler = async (req, res, next) => {
    if (config.auth.disabled) {
      res.locals.user = DEV_USER;
      return next();
    }
    if (!verifyToken || !quotaStore || (!options.verifyToken && !authReady(config))) {
      res.status(503).json({ error: 'Sign-in is not configured on the server.' });
      return;
    }
    const token = bearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Please sign in to chat.' });
      return;
    }
    try {
      res.locals.user = await verifyToken(token);
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      } else {
        console.error('[auth]', (err as Error).message);
        res.status(503).json({ error: 'Could not verify your session. Please try again.' });
      }
    }
  };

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
      exposedHeaders: ['X-Quota-Remaining'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      provider: config.provider,
      model: config.model,
      auth: config.auth.disabled ? 'disabled' : authReady(config) ? 'supabase' : 'not-configured',
      // Which settings are missing or wrong (names only, never values), to diagnose a deploy without logs.
      ...(authReady(config) ? {} : { authIssues: authConfigIssues(config.auth) }),
    });
  });

  const chatLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.rateLimitPerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down.' },
  });

  app.post('/api/chat', chatLimiter, requireUser, async (req, res) => {
    const result = validateMessages(req.body?.messages);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (!config.apiKey) {
      res.status(503).json({ error: 'The AI provider is not configured on the server.' });
      return;
    }

    // Count the request against today's quotas only once it is valid.
    const user = res.locals.user as AuthUser;
    let quota;
    try {
      quota = await quotaStore!.consume(user.id);
    } catch (err) {
      console.error('[quota]', (err as Error).message);
      res.status(503).json({ error: 'Could not check your usage limit. Please try again.' });
      return;
    }
    if (!quota.allowed) {
      console.warn(`[quota] ${quota.reason} daily limit reached (user ${user.id})`);
      res.status(429).json({
        error:
          quota.reason === 'user'
            ? `You have reached today's limit of ${config.auth.dailyUserLimit} messages. It resets at 00:00 UTC.`
            : 'The assistant has reached its daily limit. Please come back tomorrow.',
      });
      return;
    }
    res.setHeader('X-Quota-Remaining', String(quota.remaining));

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
