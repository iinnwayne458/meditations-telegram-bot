import { describe, expect, it } from 'vitest';
import { createWorkerApp, type WorkerEnv } from '../src/worker';
import type { D1Database } from '@cloudflare/workers-types';

function createStubD1(): D1Database {
  const noopResult = { success: true, meta: { changes: 0 }, results: [] };
  const stmt = {
    bind: () => stmt,
    first: async () => null,
    run: async () => noopResult,
    all: async () => noopResult,
    raw: async () => [],
  };
  return {
    prepare: () => stmt,
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    withSession: () => createStubD1(),
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database;
}

describe('Cloudflare Hono Worker routes', () => {
  const app = createWorkerApp();
  const env: WorkerEnv = {
    DB: createStubD1(),
    TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
    TELEGRAM_WEBHOOK_SECRET: 'super-secret-token',
  };

  it('serves health and corpus summary on GET /', async () => {
    const res = await app.request('/', {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; totalChapters: number; eligiblePool: number };
    expect(body.ok).toBe(true);
    expect(body.totalChapters).toBe(487);
    expect(body.eligiblePool).toBe(474);
  });

  it('rejects POST /webhook with missing or invalid secret token', async () => {
    const resMissing = await app.request(
      '/webhook',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ update_id: 1 }),
      },
      env
    );
    expect(resMissing.status).toBe(401);

    const resWrong = await app.request(
      '/webhook',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Telegram-Bot-Api-Secret-Token': 'wrong-secret',
        },
        body: JSON.stringify({ update_id: 1 }),
      },
      env
    );
    expect(resWrong.status).toBe(401);
  });
});
