import { Bot, GrammyError, InlineKeyboard, type Context } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import type { CorpusService } from './corpus';
import { getMessages, type LocaleCode } from './i18n';
import type { BotRepository } from './repository';
import {
  MeditationsBotService,
  type EditOutcome,
  type InlineKeyboardSpec,
  type TelegramTransport,
} from './service';

const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 10_000;

function toGrammyKeyboard(spec: InlineKeyboardSpec): InlineKeyboard {
  const kb = new InlineKeyboard();
  spec.forEach((row, rowIdx) => {
    if (rowIdx > 0) kb.row();
    for (const btn of row) {
      kb.text(btn.text, btn.callbackData);
    }
  });
  return kb;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isBlockedError(err: unknown): boolean {
  if (!(err instanceof GrammyError)) return false;
  return (
    err.error_code === 403 ||
    /bot was blocked|user is deactivated|chat not found/i.test(err.description)
  );
}

function isMessageNotModifiedError(err: unknown): boolean {
  return err instanceof GrammyError && /message is not modified/i.test(err.description);
}

function isMessageNotEditableError(err: unknown): boolean {
  if (!(err instanceof GrammyError)) return false;
  return /message to edit not found|message can't be edited|message_id_invalid/i.test(
    err.description
  );
}

async function withTelegramRetry<T>(fn: () => Promise<T>): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const retryAfterSec = err.parameters?.retry_after ?? 1;
        const delayMs = Math.min(Math.max(retryAfterSec * 1000 + 150, 250), MAX_RETRY_AFTER_MS);
        attempt += 1;
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }
}

export function createGrammyTransport(bot: Bot<Context>): TelegramTransport {
  return {
    async sendMessage(chatId, text, keyboard) {
      try {
        const sent = await withTelegramRetry(() =>
          bot.api.sendMessage(chatId, text, {
            reply_markup: toGrammyKeyboard(keyboard),
            link_preview_options: { is_disabled: true },
          })
        );
        return { messageId: sent.message_id };
      } catch (err) {
        if (isBlockedError(err)) {
          return null;
        }
        throw err;
      }
    },

    async editMessageText(chatId, messageId, text, keyboard): Promise<EditOutcome> {
      try {
        await withTelegramRetry(() =>
          bot.api.editMessageText(chatId, messageId, text, {
            reply_markup: toGrammyKeyboard(keyboard),
            link_preview_options: { is_disabled: true },
          })
        );
        return 'edited';
      } catch (err) {
        if (isBlockedError(err)) return 'blocked';
        if (isMessageNotModifiedError(err)) return 'not_modified';
        if (isMessageNotEditableError(err)) return 'not_editable';
        throw err;
      }
    },

    async editMessageReplyMarkup(chatId, messageId, keyboard): Promise<EditOutcome> {
      try {
        await withTelegramRetry(() =>
          bot.api.editMessageReplyMarkup(chatId, messageId, {
            reply_markup: toGrammyKeyboard(keyboard),
          })
        );
        return 'edited';
      } catch (err) {
        if (isBlockedError(err)) return 'blocked';
        if (isMessageNotModifiedError(err)) return 'not_modified';
        if (isMessageNotEditableError(err)) return 'not_editable';
        throw err;
      }
    },

    async answerCallbackQuery(callbackQueryId, text) {
      try {
        await withTelegramRetry(() =>
          bot.api.answerCallbackQuery(callbackQueryId, text ? { text } : undefined)
        );
      } catch (err) {
        if (isBlockedError(err)) return;
        // Ignore expired callback query timeouts cleanly
        if (err instanceof GrammyError && /query is too old/i.test(err.description)) {
          return;
        }
        throw err;
      }
    },
  };
}

export function createMeditationsBot(options: {
  token: string;
  repo: BotRepository;
  corpus: CorpusService;
  botInfo?: BotFullInfo;
  locale?: LocaleCode;
}): Bot<Context> {
  const bot = new Bot<Context>(options.token, {
    botInfo: options.botInfo,
  });
  const transport = createGrammyTransport(bot);
  const service = new MeditationsBotService(
    options.repo,
    options.corpus,
    transport,
    options.locale ?? 'en'
  );

  // Idempotent update deduplication using D1 processed_updates
  bot.use(async (ctx, next) => {
    const updateId = ctx.update.update_id;
    if (typeof updateId === 'number') {
      const claimed = await options.repo.claimUpdate(updateId);
      if (!claimed) {
        return;
      }
    }
    await next();
  });

  bot.command('start', async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    if (ctx.chat.type !== 'private') return;
    await service.handleStart(ctx.from.id, ctx.chat.id);
  });

  bot.command('about', async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    if (ctx.chat.type !== 'private') return;
    await service.handleAbout(ctx.from.id, ctx.chat.id);
  });

  bot.on('callback_query:data', async (ctx) => {
    if (!ctx.from) return;
    const chatId = ctx.callbackQuery.message?.chat.id ?? ctx.from.id;
    const sourceMessageId = ctx.callbackQuery.message?.message_id;
    await service.handleCallback(
      ctx.from.id,
      chatId,
      ctx.callbackQuery.id,
      ctx.callbackQuery.data,
      sourceMessageId
    );
  });

  bot.catch((err) => {
    console.error('Telegram bot update error:', err.error);
  });

  return bot;
}

export async function registerTelegramProfile(
  token: string,
  locale: LocaleCode = 'en'
): Promise<void> {
  const bot = new Bot(token);
  const msg = getMessages(locale);

  await bot.api.setMyCommands([
    { command: 'start', description: msg.commands.startDescription },
    { command: 'about', description: msg.commands.aboutDescription },
  ]);

  await bot.api.setMyShortDescription(msg.botProfile.shortDescription);

  await bot.api.setMyDescription(msg.botProfile.description);
}
