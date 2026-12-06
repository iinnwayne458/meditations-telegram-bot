import type { D1Database } from '@cloudflare/workers-types';
import type { BotRepository, SavedPage, SavedRecord, UserRecord } from './repository';

const D1_INSERT_CHUNK_SIZE = 45; // 45 * 2 = 90 bound params (< D1 100-param limit)
const UPDATE_RETENTION_SECONDS = 7 * 24 * 60 * 60;

interface D1UserRow {
  telegram_id: number;
  main_message_id: number | null;
  current_ref: string | null;
  created_at: number;
}

interface D1SavedRow {
  ref: string;
  saved_at: number;
}

export class D1BotRepository implements BotRepository {
  constructor(private readonly db: D1Database) {}

  async claimUpdate(updateId: number): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);
    const result = await this.db
      .prepare('INSERT OR IGNORE INTO processed_updates (update_id, processed_at) VALUES (?, ?)')
      .bind(updateId, now)
      .run();

    const claimed = (result.meta?.changes ?? 0) > 0;
    if (claimed && updateId % 100 === 0) {
      await this.db
        .prepare('DELETE FROM processed_updates WHERE processed_at < ?')
        .bind(now - UPDATE_RETENTION_SECONDS)
        .run();
    }
    return claimed;
  }

  async getUser(telegramId: number): Promise<UserRecord | null> {
    const row = await this.db
      .prepare('SELECT telegram_id, main_message_id, current_ref, created_at FROM users WHERE telegram_id = ?')
      .bind(telegramId)
      .first<D1UserRow>();

    if (!row) return null;
    return {
      telegramId: row.telegram_id,
      mainMessageId: row.main_message_id,
      currentRef: row.current_ref,
      createdAt: row.created_at,
    };
  }

  async ensureUser(telegramId: number): Promise<UserRecord> {
    const now = Math.floor(Date.now() / 1000);
    await this.db
      .prepare('INSERT OR IGNORE INTO users (telegram_id, created_at) VALUES (?, ?)')
      .bind(telegramId, now)
      .run();

    const user = await this.getUser(telegramId);
    if (!user) {
      throw new Error(`Failed to load user ${telegramId} after ensureUser`);
    }
    return user;
  }

  async setMainMessage(
    telegramId: number,
    messageId: number,
    currentRef?: string | null
  ): Promise<void> {
    await this.ensureUser(telegramId);
    if (currentRef !== undefined) {
      await this.db
        .prepare('UPDATE users SET main_message_id = ?, current_ref = ? WHERE telegram_id = ?')
        .bind(messageId, currentRef, telegramId)
        .run();
    } else {
      await this.db
        .prepare('UPDATE users SET main_message_id = ? WHERE telegram_id = ?')
        .bind(messageId, telegramId)
        .run();
    }
  }

  async setCurrentRef(telegramId: number, currentRef: string): Promise<void> {
    await this.ensureUser(telegramId);
    await this.db
      .prepare('UPDATE users SET current_ref = ? WHERE telegram_id = ?')
      .bind(currentRef, telegramId)
      .run();
  }

  async drawFromBag(
    telegramId: number,
    poolRefs: string[],
    excludeRef?: string | null
  ): Promise<string> {
    if (poolRefs.length === 0) {
      throw new Error('Cannot draw from empty corpus pool');
    }
    await this.ensureUser(telegramId);

    // Keep bag aligned with current pool config by picking only valid pool refs
    let candidate = await this.pickAndDeleteBagRef(telegramId, poolRefs, excludeRef);
    if (candidate) {
      return candidate;
    }

    // Bag is empty (or contains no valid pool refs): reset and refill
    await this.db.prepare('DELETE FROM bag WHERE user_id = ?').bind(telegramId).run();

    const statements = [];
    for (let i = 0; i < poolRefs.length; i += D1_INSERT_CHUNK_SIZE) {
      const chunk = poolRefs.slice(i, i + D1_INSERT_CHUNK_SIZE);
      const placeholders = chunk.map(() => '(?, ?)').join(', ');
      const bindings: Array<number | string> = [];
      for (const ref of chunk) {
        bindings.push(telegramId, ref);
      }
      statements.push(
        this.db
          .prepare(`INSERT OR IGNORE INTO bag (user_id, ref) VALUES ${placeholders}`)
          .bind(...bindings)
      );
    }

    if (statements.length > 0) {
      await this.db.batch(statements);
    }

    candidate = await this.pickAndDeleteBagRef(telegramId, poolRefs, excludeRef);
    if (!candidate) {
      // Fallback if pool has length 1 and excludeRef matched it
      const row = await this.db
        .prepare('SELECT ref FROM bag WHERE user_id = ? ORDER BY RANDOM() LIMIT 1')
        .bind(telegramId)
        .first<{ ref: string }>();
      if (!row) {
        throw new Error('Failed to draw passage after bag refill');
      }
      await this.db
        .prepare('DELETE FROM bag WHERE user_id = ? AND ref = ?')
        .bind(telegramId, row.ref)
        .run();
      return row.ref;
    }

    return candidate;
  }

  private async pickAndDeleteBagRef(
    telegramId: number,
    poolRefs: string[],
    excludeRef?: string | null
  ): Promise<string | null> {
    const poolSet = new Set(poolRefs);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const avoid = excludeRef && poolRefs.length > 1 ? excludeRef : null;
      const row = avoid
        ? await this.db
            .prepare('SELECT ref FROM bag WHERE user_id = ? AND ref != ? ORDER BY RANDOM() LIMIT 1')
            .bind(telegramId, avoid)
            .first<{ ref: string }>()
        : await this.db
            .prepare('SELECT ref FROM bag WHERE user_id = ? ORDER BY RANDOM() LIMIT 1')
            .bind(telegramId)
            .first<{ ref: string }>();

      if (!row) {
        return null;
      }

      const del = await this.db
        .prepare('DELETE FROM bag WHERE user_id = ? AND ref = ?')
        .bind(telegramId, row.ref)
        .run();

      if ((del.meta?.changes ?? 0) > 0 && poolSet.has(row.ref)) {
        return row.ref;
      }
    }

    return null;
  }

  async isSaved(telegramId: number, ref: string): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT 1 AS found FROM saved WHERE user_id = ? AND ref = ? LIMIT 1')
      .bind(telegramId, ref)
      .first<{ found: number }>();
    return Boolean(row);
  }

  async saveRef(telegramId: number, ref: string): Promise<boolean> {
    await this.ensureUser(telegramId);
    const now = Math.floor(Date.now() / 1000);
    const result = await this.db
      .prepare('INSERT OR IGNORE INTO saved (user_id, ref, saved_at) VALUES (?, ?, ?)')
      .bind(telegramId, ref, now)
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }

  async unsaveRef(telegramId: number, ref: string): Promise<boolean> {
    const result = await this.db
      .prepare('DELETE FROM saved WHERE user_id = ? AND ref = ?')
      .bind(telegramId, ref)
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }

  async listSaved(telegramId: number, page: number, pageSize: number): Promise<SavedPage> {
    const countRow = await this.db
      .prepare('SELECT COUNT(*) AS total FROM saved WHERE user_id = ?')
      .bind(telegramId)
      .first<{ total: number }>();

    const total = countRow?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(0, page), totalPages - 1);
    const offset = safePage * pageSize;

    const { results } = await this.db
      .prepare(
        'SELECT ref, saved_at FROM saved WHERE user_id = ? ORDER BY saved_at DESC, id DESC LIMIT ? OFFSET ?'
      )
      .bind(telegramId, pageSize, offset)
      .all<D1SavedRow>();

    const items: SavedRecord[] = (results ?? []).map((row) => ({
      ref: row.ref,
      savedAt: row.saved_at,
    }));

    return {
      items,
      total,
      page: safePage,
      totalPages,
    };
  }
}
