import { encodeCallback } from './callbacks';
import type { CorpusService } from './corpus';
import { getMessages, type LocaleCode } from './i18n';
import type { BotRepository } from './repository';

export const SAVED_PAGE_SIZE = 5;

export interface InlineButtonSpec {
  text: string;
  callbackData: string;
}

export type InlineKeyboardSpec = InlineButtonSpec[][];

export type EditOutcome = 'edited' | 'not_modified' | 'not_editable' | 'blocked';

export interface TelegramTransport {
  sendMessage(
    chatId: number,
    text: string,
    keyboard: InlineKeyboardSpec
  ): Promise<{ messageId: number } | null>;
  editMessageText(
    chatId: number,
    messageId: number,
    text: string,
    keyboard: InlineKeyboardSpec
  ): Promise<EditOutcome>;
  editMessageReplyMarkup(
    chatId: number,
    messageId: number,
    keyboard: InlineKeyboardSpec
  ): Promise<EditOutcome>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
}

export class MeditationsBotService {
  constructor(
    private readonly repo: BotRepository,
    private readonly corpus: CorpusService,
    private readonly transport: TelegramTransport,
    private readonly locale: LocaleCode = 'en'
  ) {}

  private get msg() {
    return getMessages(this.locale);
  }

  buildMainKeyboard(ref: string, saved: boolean): InlineKeyboardSpec {
    return [
      [
        { text: this.msg.buttons.reroll, callbackData: encodeCallback({ type: 'reroll' }) },
        saved
          ? { text: this.msg.buttons.unsave, callbackData: encodeCallback({ type: 'unsave', ref }) }
          : { text: this.msg.buttons.save, callbackData: encodeCallback({ type: 'save', ref }) },
        { text: this.msg.buttons.saved, callbackData: encodeCallback({ type: 'list', page: 0 }) },
      ],
    ];
  }

  buildSavedListKeyboard(
    refs: string[],
    page: number,
    totalPages: number
  ): InlineKeyboardSpec {
    const rows: InlineKeyboardSpec = [];

    if (refs.length > 0) {
      rows.push(
        refs.map((ref) => ({
          text: ref,
          callbackData: encodeCallback({ type: 'view', ref, page }),
        }))
      );
    }

    if (totalPages > 1) {
      const navRow: InlineButtonSpec[] = [];
      if (page > 0) {
        navRow.push({
          text: this.msg.buttons.prev,
          callbackData: encodeCallback({ type: 'list', page: page - 1 }),
        });
      }
      if (page + 1 < totalPages) {
        navRow.push({
          text: this.msg.buttons.next,
          callbackData: encodeCallback({ type: 'list', page: page + 1 }),
        });
      }
      if (navRow.length > 0) {
        rows.push(navRow);
      }
    }

    rows.push([{ text: this.msg.buttons.back, callbackData: encodeCallback({ type: 'back' }) }]);
    return rows;
  }

  buildSavedDetailKeyboard(ref: string, page: number): InlineKeyboardSpec {
    return [
      [
        {
          text: this.msg.buttons.delete,
          callbackData: encodeCallback({ type: 'delete', ref, page }),
        },
        {
          text: this.msg.buttons.back,
          callbackData: encodeCallback({ type: 'list', page }),
        },
      ],
    ];
  }

  buildAboutKeyboard(): InlineKeyboardSpec {
    return [[{ text: this.msg.buttons.back, callbackData: encodeCallback({ type: 'back' }) }]];
  }

  private async upsertMainMessage(
    userId: number,
    chatId: number,
    text: string,
    keyboard: InlineKeyboardSpec,
    nextCurrentRef?: string | null,
    forceNewMessage = false
  ): Promise<void> {
    const user = await this.repo.ensureUser(userId);

    if (!forceNewMessage && user.mainMessageId !== null) {
      const outcome = await this.transport.editMessageText(
        chatId,
        user.mainMessageId,
        text,
        keyboard
      );
      if (outcome === 'blocked') {
        return;
      }
      if (outcome === 'edited' || outcome === 'not_modified') {
        if (nextCurrentRef) {
          await this.repo.setCurrentRef(userId, nextCurrentRef);
        }
        return;
      }
    }

    const sent = await this.transport.sendMessage(chatId, text, keyboard);
    if (!sent) {
      return; // User blocked bot
    }
    await this.repo.setMainMessage(
      userId,
      sent.messageId,
      nextCurrentRef !== undefined ? nextCurrentRef : user.currentRef
    );
  }

  private async renderMainPassage(
    userId: number,
    chatId: number,
    ref: string,
    forceNewMessage = false
  ): Promise<void> {
    const text = this.corpus.formatPassage(ref);
    if (!text) {
      throw new Error(`Invalid passage ref "${ref}"`);
    }
    const saved = await this.repo.isSaved(userId, ref);
    const keyboard = this.buildMainKeyboard(ref, saved);
    await this.upsertMainMessage(userId, chatId, text, keyboard, ref, forceNewMessage);
  }

  async handleStart(userId: number, chatId: number): Promise<void> {
    const user = await this.repo.ensureUser(userId);
    const ref = await this.repo.drawFromBag(userId, this.corpus.poolRefs, user.currentRef);
    await this.renderMainPassage(userId, chatId, ref, true);
  }

  async handleAbout(userId: number, chatId: number): Promise<void> {
    await this.upsertMainMessage(
      userId,
      chatId,
      this.msg.aboutText,
      this.buildAboutKeyboard(),
      undefined,
      false
    );
  }

  async handleCallback(
    userId: number,
    chatId: number,
    callbackQueryId: string,
    rawData: string,
    sourceMessageId?: number
  ): Promise<void> {
    const { parseCallbackData } = await import('./callbacks');
    const action = parseCallbackData(rawData);
    if (!action) {
      await this.transport.answerCallbackQuery(callbackQueryId, this.msg.toasts.invalidAction);
      return;
    }

    const user = await this.repo.ensureUser(userId);
    // Sync mainMessageId if callback came from a valid message and user had none
    if (sourceMessageId && user.mainMessageId === null) {
      await this.repo.setMainMessage(userId, sourceMessageId, user.currentRef);
    }

    switch (action.type) {
      case 'reroll': {
        await this.transport.answerCallbackQuery(callbackQueryId);
        const ref = await this.repo.drawFromBag(userId, this.corpus.poolRefs, user.currentRef);
        await this.renderMainPassage(userId, chatId, ref, false);
        return;
      }

      case 'save': {
        const chapter = this.corpus.getChapter(action.ref);
        if (!chapter) {
          await this.transport.answerCallbackQuery(callbackQueryId, this.msg.toasts.notFound);
          return;
        }
        await this.repo.saveRef(userId, action.ref);
        await this.transport.answerCallbackQuery(callbackQueryId, this.msg.toasts.saved(action.ref));
        await this.updateSaveMarkupOrResend(userId, chatId, action.ref, true, sourceMessageId);
        return;
      }

      case 'unsave': {
        const chapter = this.corpus.getChapter(action.ref);
        if (!chapter) {
          await this.transport.answerCallbackQuery(callbackQueryId, this.msg.toasts.notFound);
          return;
        }
        await this.repo.unsaveRef(userId, action.ref);
        await this.transport.answerCallbackQuery(
          callbackQueryId,
          this.msg.toasts.unsaved(action.ref)
        );
        await this.updateSaveMarkupOrResend(userId, chatId, action.ref, false, sourceMessageId);
        return;
      }

      case 'list': {
        await this.transport.answerCallbackQuery(callbackQueryId);
        await this.renderSavedList(userId, chatId, action.page);
        return;
      }

      case 'view': {
        const text = this.corpus.formatPassage(action.ref);
        if (!text) {
          await this.transport.answerCallbackQuery(callbackQueryId, this.msg.toasts.notFound);
          return;
        }
        await this.transport.answerCallbackQuery(callbackQueryId);
        const keyboard = this.buildSavedDetailKeyboard(action.ref, action.page);
        await this.upsertMainMessage(userId, chatId, text, keyboard, undefined, false);
        return;
      }

      case 'delete': {
        await this.repo.unsaveRef(userId, action.ref);
        await this.transport.answerCallbackQuery(
          callbackQueryId,
          this.msg.toasts.deleted(action.ref)
        );
        await this.renderSavedList(userId, chatId, action.page);
        return;
      }

      case 'back': {
        await this.transport.answerCallbackQuery(callbackQueryId);
        let ref = user.currentRef;
        if (!ref || !this.corpus.getChapter(ref)) {
          ref = await this.repo.drawFromBag(userId, this.corpus.poolRefs, null);
        }
        await this.renderMainPassage(userId, chatId, ref, false);
        return;
      }
    }
  }

  private async updateSaveMarkupOrResend(
    userId: number,
    chatId: number,
    ref: string,
    saved: boolean,
    sourceMessageId?: number
  ): Promise<void> {
    const user = await this.repo.ensureUser(userId);
    const targetMessageId = user.mainMessageId ?? sourceMessageId ?? null;
    const keyboard = this.buildMainKeyboard(ref, saved);

    if (targetMessageId !== null) {
      const outcome = await this.transport.editMessageReplyMarkup(chatId, targetMessageId, keyboard);
      if (outcome === 'edited' || outcome === 'not_modified' || outcome === 'blocked') {
        return;
      }
    }

    const text = this.corpus.formatPassage(ref);
    if (!text) return;
    await this.upsertMainMessage(userId, chatId, text, keyboard, ref, true);
  }

  private async renderSavedList(userId: number, chatId: number, requestedPage: number): Promise<void> {
    const pageData = await this.repo.listSaved(userId, requestedPage, SAVED_PAGE_SIZE);

    if (pageData.total === 0) {
      const keyboard = this.buildSavedListKeyboard([], 0, 1);
      await this.upsertMainMessage(
        userId,
        chatId,
        this.msg.savedList.empty,
        keyboard,
        undefined,
        false
      );
      return;
    }

    const refs = pageData.items.map((item) => item.ref);
    const text = this.msg.savedList.header(pageData.total, pageData.page, pageData.totalPages);
    const keyboard = this.buildSavedListKeyboard(refs, pageData.page, pageData.totalPages);
    await this.upsertMainMessage(userId, chatId, text, keyboard, undefined, false);
  }
}
