import type { BotRepository, SavedPage, SavedRecord, UserRecord } from './repository';

interface InternalSavedEntry {
  seq: number;
  ref: string;
  savedAt: number;
}

export class MemoryBotRepository implements BotRepository {
  private readonly users = new Map<number, UserRecord>();
  private readonly saved = new Map<number, InternalSavedEntry[]>();
  private readonly bags = new Map<number, Set<string>>();
  private readonly updates = new Set<number>();
  private seqCounter = 0;

  constructor(private readonly randomFn: () => number = Math.random) {}

  async claimUpdate(updateId: number): Promise<boolean> {
    if (this.updates.has(updateId)) {
      return false;
    }
    this.updates.add(updateId);
    return true;
  }

  async getUser(telegramId: number): Promise<UserRecord | null> {
    const u = this.users.get(telegramId);
    return u ? { ...u } : null;
  }

  async ensureUser(telegramId: number): Promise<UserRecord> {
    let user = this.users.get(telegramId);
    if (!user) {
      user = {
        telegramId,
        mainMessageId: null,
        currentRef: null,
        createdAt: Math.floor(Date.now() / 1000),
      };
      this.users.set(telegramId, user);
    }
    return { ...user };
  }

  async setMainMessage(
    telegramId: number,
    messageId: number,
    currentRef?: string | null
  ): Promise<void> {
    const user = await this.ensureUser(telegramId);
    user.mainMessageId = messageId;
    if (currentRef !== undefined) {
      user.currentRef = currentRef;
    }
    this.users.set(telegramId, user);
  }

  async setCurrentRef(telegramId: number, currentRef: string): Promise<void> {
    const user = await this.ensureUser(telegramId);
    user.currentRef = currentRef;
    this.users.set(telegramId, user);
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

    const poolSet = new Set(poolRefs);
    let bag = this.bags.get(telegramId);
    if (!bag) {
      bag = new Set();
      this.bags.set(telegramId, bag);
    }

    // Prune refs no longer in pool
    for (const ref of Array.from(bag)) {
      if (!poolSet.has(ref)) {
        bag.delete(ref);
      }
    }

    if (bag.size === 0) {
      for (const ref of poolRefs) {
        bag.add(ref);
      }
    }

    let candidates = Array.from(bag);
    if (excludeRef && candidates.length > 1) {
      const filtered = candidates.filter((r) => r !== excludeRef);
      if (filtered.length > 0) {
        candidates = filtered;
      }
    }

    const idx = Math.floor(this.randomFn() * candidates.length);
    const chosen = candidates[Math.min(idx, candidates.length - 1)];
    bag.delete(chosen);
    return chosen;
  }

  async isSaved(telegramId: number, ref: string): Promise<boolean> {
    const list = this.saved.get(telegramId) ?? [];
    return list.some((item) => item.ref === ref);
  }

  async saveRef(telegramId: number, ref: string): Promise<boolean> {
    await this.ensureUser(telegramId);
    const list = this.saved.get(telegramId) ?? [];
    if (list.some((item) => item.ref === ref)) {
      return false;
    }
    this.seqCounter += 1;
    list.push({
      seq: this.seqCounter,
      ref,
      savedAt: Math.floor(Date.now() / 1000),
    });
    this.saved.set(telegramId, list);
    return true;
  }

  async unsaveRef(telegramId: number, ref: string): Promise<boolean> {
    const list = this.saved.get(telegramId);
    if (!list) return false;
    const next = list.filter((item) => item.ref !== ref);
    if (next.length === list.length) {
      return false;
    }
    this.saved.set(telegramId, next);
    return true;
  }

  async listSaved(telegramId: number, page: number, pageSize: number): Promise<SavedPage> {
    const list = [...(this.saved.get(telegramId) ?? [])].sort((a, b) => {
      if (b.savedAt !== a.savedAt) return b.savedAt - a.savedAt;
      return b.seq - a.seq;
    });

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(0, page), totalPages - 1);
    const slice = list.slice(safePage * pageSize, safePage * pageSize + pageSize);

    const items: SavedRecord[] = slice.map((item) => ({
      ref: item.ref,
      savedAt: item.savedAt,
    }));

    return {
      items,
      total,
      page: safePage,
      totalPages,
    };
  }
}
