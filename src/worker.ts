import type { D1Database } from '@cloudflare/workers-types';
import { webhookCallback } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import { Hono } from 'hono';
import { createCorpusService, filterConfigFromEnv } from './bot/corpus';
import { D1BotRepository } from './bot/d1-repository';
import { createMeditationsBot } from './bot/grammy-bot';

export interface WorkerEnv {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  TELEGRAM_BOT_INFO?: string;
  EXCLUDE_MISSING_WORD?: string;
  EXCLUDE_ELLIPSIS?: string;
  EXCLUDE_OBELUS?: string;
  MIN_CHAPTER_LENGTH?: string;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i += 1) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function parseBotInfo(raw?: string): BotFullInfo | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as BotFullInfo;
  } catch {
    return undefined;
  }
}

export function createWorkerApp() {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  app.get('/', (c) => {
    const corpus = createCorpusService(filterConfigFromEnv(c.env));
    return c.json({
      ok: true,
      service: 'meditations-greek-bot',
      totalChapters: corpus.corpus.metadata.buildStats.totalChapters,
      eligiblePool: corpus.poolRefs.length,
    });
  });

  app.get('/health', (c) => {
    return c.json({ ok: true });
  });

  app.post('/webhook', async (c) => {
    const secret = c.env.TELEGRAM_WEBHOOK_SECRET;
    const token = c.env.TELEGRAM_BOT_TOKEN;
    if (!secret || !token) {
      return c.json({ error: 'Worker secrets not configured' }, 500);
    }

    const headerSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token') ?? '';
    if (!timingSafeEqualString(headerSecret, secret)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const repo = new D1BotRepository(c.env.DB);
    const corpus = createCorpusService(filterConfigFromEnv(c.env));
    const bot = createMeditationsBot({
      token,
      repo,
      corpus,
      botInfo: parseBotInfo(c.env.TELEGRAM_BOT_INFO),
    });

    const handleWebhook = webhookCallback(bot, 'hono', {
      secretToken: secret,
    });

    return handleWebhook(c);
  });

  return app;
}

const app = createWorkerApp();

export default {
  fetch: app.fetch,
};
