export interface UserRecord {
  telegramId: number;
  mainMessageId: number | null;
  currentRef: string | null;
  createdAt: number;
}

export interface SavedRecord {
  ref: string;
  savedAt: number;
}

export interface SavedPage {
  items: SavedRecord[];
  total: number;
  page: number;
  totalPages: number;
}

export interface BotRepository {
  /**
   * Claims an update_id atomically. Returns true if this update is new and should be processed,
   * false if it was already processed (idempotency guard).
   */
  claimUpdate(updateId: number): Promise<boolean>;

  getUser(telegramId: number): Promise<UserRecord | null>;
  ensureUser(telegramId: number): Promise<UserRecord>;
  setMainMessage(telegramId: number, messageId: number, currentRef?: string | null): Promise<void>;
  setCurrentRef(telegramId: number, currentRef: string): Promise<void>;

  /**
   * Draws one unseen ref from the user's shuffle bag, refilling from poolRefs when empty.
   * Avoids repeating excludeRef on a refill boundary when poolRefs has > 1 item.
   */
  drawFromBag(telegramId: number, poolRefs: string[], excludeRef?: string | null): Promise<string>;

  isSaved(telegramId: number, ref: string): Promise<boolean>;
  saveRef(telegramId: number, ref: string): Promise<boolean>;
  unsaveRef(telegramId: number, ref: string): Promise<boolean>;
  listSaved(telegramId: number, page: number, pageSize: number): Promise<SavedPage>;
}
