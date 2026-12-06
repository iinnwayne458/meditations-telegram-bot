import { describe, expect, it } from 'vitest';
import { parseCallbackData } from '../src/bot/callbacks';
import { createCorpusService } from '../src/bot/corpus';
import { MemoryBotRepository } from '../src/bot/memory-repository';
import {
  MeditationsBotService,
  type EditOutcome,
  type InlineKeyboardSpec,
  type TelegramTransport,
} from '../src/bot/service';
import { DEFAULT_FILTER_CONFIG } from '../src/corpus/types';

interface RecordedMessage {
  messageId: number;
  chatId: number;
  text: string;
  keyboard: InlineKeyboardSpec;
}

class MockTelegramTransport implements TelegramTransport {
  public nextId = 100;
  public messages = new Map<number, RecordedMessage>();
  public toasts: Array<{ id: string; text?: string }> = [];
  public failNextEditAsNotEditable = false;
  public sendCount = 0;
  public editCount = 0;

  async sendMessage(chatId: number, text: string, keyboard: InlineKeyboardSpec) {
    this.sendCount += 1;
    const messageId = this.nextId++;
    this.messages.set(messageId, { messageId, chatId, text, keyboard });
    return { messageId };
  }

  async editMessageText(
    chatId: number,
    messageId: number,
    text: string,
    keyboard: InlineKeyboardSpec
  ): Promise<EditOutcome> {
    this.editCount += 1;
    if (this.failNextEditAsNotEditable) {
      this.failNextEditAsNotEditable = false;
      return 'not_editable';
    }
    const existing = this.messages.get(messageId);
    if (!existing) return 'not_editable';
    this.messages.set(messageId, { messageId, chatId, text, keyboard });
    return 'edited';
  }

  async editMessageReplyMarkup(
    _chatId: number,
    messageId: number,
    keyboard: InlineKeyboardSpec
  ): Promise<EditOutcome> {
    this.editCount += 1;
    if (this.failNextEditAsNotEditable) {
      this.failNextEditAsNotEditable = false;
      return 'not_editable';
    }
    const existing = this.messages.get(messageId);
    if (!existing) return 'not_editable';
    this.messages.set(messageId, { ...existing, keyboard });
    return 'edited';
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    this.toasts.push({ id: callbackQueryId, text });
  }
}

describe('Shuffle bag, single-message bot flows, Save/Unsave, and pagination', () => {
  const corpus = createCorpusService(DEFAULT_FILTER_CONFIG);

  it('draws every passage in a pool once before resetting without immediate repeats', async () => {
    const repo = new MemoryBotRepository();
    const miniPool = ['1.1', '1.2', '1.3', '1.4', '1.5'];

    const cycle1: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < miniPool.length; i += 1) {
      const ref = await repo.drawFromBag(1, miniPool, last);
      cycle1.push(ref);
      last = ref;
    }

    expect(new Set(cycle1).size).toBe(miniPool.length);

    // Next draw triggers bag reset and must not immediately repeat last draw
    const firstOfCycle2 = await repo.drawFromBag(1, miniPool, last);
    expect(firstOfCycle2).not.toBe(last);

    // Independent user has a full fresh bag
    const user2Draw = await repo.drawFromBag(2, miniPool, null);
    expect(miniPool).toContain(user2Draw);
  });

  it('sends one message on /start and edits it for Reroll, Save/Unsave, /about, and Back', async () => {
    const repo = new MemoryBotRepository();
    const transport = new MockTelegramTransport();
    const service = new MeditationsBotService(repo, corpus, transport);

    await service.handleStart(10, 10);
    expect(transport.sendCount).toBe(1);
    const user = await repo.getUser(10);
    expect(user?.mainMessageId).toBe(100);
    const initialMsg = transport.messages.get(100)!;
    const initialRef = initialMsg.text.split('\n').pop()!;
    expect(initialMsg.text).toBe(`${corpus.getChapter(initialRef)!.text}\n${initialRef}`);
    expect(initialMsg.keyboard[0].map((b) => b.text)).toEqual(['Reroll', 'Save', 'Saved']);

    // Save flips button to Unsave
    await service.handleCallback(10, 10, 'cb1', `s:${initialRef}`, 100);
    expect(transport.sendCount).toBe(1);
    expect(transport.messages.get(100)!.keyboard[0][1].text).toBe('Unsave');
    expect(transport.toasts.at(-1)?.text).toBe(`Saved ${initialRef}`);

    // Duplicate save is idempotent
    await service.handleCallback(10, 10, 'cb2', `s:${initialRef}`, 100);
    expect((await repo.listSaved(10, 0, 10)).total).toBe(1);

    // Unsave flips button back to Save
    await service.handleCallback(10, 10, 'cb3', `u:${initialRef}`, 100);
    expect(transport.messages.get(100)!.keyboard[0][1].text).toBe('Save');
    expect((await repo.listSaved(10, 0, 10)).total).toBe(0);

    // Reroll edits the same message
    await service.handleCallback(10, 10, 'cb4', 'r', 100);
    expect(transport.sendCount).toBe(1);
    const rerolledRef = transport.messages.get(100)!.text.split('\n').pop()!;
    expect(rerolledRef).not.toBe(initialRef);

    // /about edits main message with Back button, and Back restores rerolledRef
    await service.handleAbout(10, 10);
    expect(transport.sendCount).toBe(1);
    expect(transport.messages.get(100)!.text).toContain('CC BY-SA 4.0');
    expect(transport.messages.get(100)!.keyboard[0][0].text).toBe('Back');

    await service.handleCallback(10, 10, 'cb5', 'b', 100);
    expect(transport.messages.get(100)!.text.split('\n').pop()).toBe(rerolledRef);
  });

  it('sends a new main message and updates mainMessageId if editing fails', async () => {
    const repo = new MemoryBotRepository();
    const transport = new MockTelegramTransport();
    const service = new MeditationsBotService(repo, corpus, transport);

    await service.handleStart(20, 20);
    expect((await repo.getUser(20))?.mainMessageId).toBe(100);

    transport.failNextEditAsNotEditable = true;
    await service.handleCallback(20, 20, 'cb1', 'r', 100);
    expect(transport.sendCount).toBe(2);
    expect((await repo.getUser(20))?.mainMessageId).toBe(101);
  });

  it('paginates Saved list 5 items per page newest-first and handles Delete + empty state', async () => {
    const repo = new MemoryBotRepository();
    const transport = new MockTelegramTransport();
    const service = new MeditationsBotService(repo, corpus, transport);

    await service.handleStart(30, 30);

    // Empty Saved list
    await service.handleCallback(30, 30, 'cb0', 'l:0', 100);
    expect(transport.messages.get(100)!.text).toBe('No saved passages yet.');
    expect(transport.messages.get(100)!.keyboard[0].map((b) => b.text)).toEqual(['Back']);

    // Save 7 passages in order
    const refs = ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7'];
    for (const r of refs) {
      await repo.saveRef(30, r);
    }

    // Page 0 shows newest 5: 1.7..1.3
    await service.handleCallback(30, 30, 'cb1', 'l:0', 100);
    const page0 = transport.messages.get(100)!;
    expect(page0.text).toBe('Saved (7) · Page 1/2');
    expect(page0.keyboard[0].map((b) => b.text)).toEqual(['1.7', '1.6', '1.5', '1.4', '1.3']);
    expect(page0.keyboard[1].map((b) => b.text)).toEqual(['Next']);

    // Page 1 shows remaining 2: 1.2, 1.1
    await service.handleCallback(30, 30, 'cb2', 'l:1', 100);
    const page1 = transport.messages.get(100)!;
    expect(page1.text).toBe('Saved (7) · Page 2/2');
    expect(page1.keyboard[0].map((b) => b.text)).toEqual(['1.2', '1.1']);
    expect(page1.keyboard[1].map((b) => b.text)).toEqual(['Prev']);

    // View 1.2 detail
    await service.handleCallback(30, 30, 'cb3', 'v:1.2:1', 100);
    const detail = transport.messages.get(100)!;
    expect(detail.text).toBe(`${corpus.getChapter('1.2')!.text}\n1.2`);
    expect(detail.keyboard[0].map((b) => b.text)).toEqual(['Delete', 'Back']);

    // Delete 1.2 -> returns to Saved page 1 with 1.1 remaining
    await service.handleCallback(30, 30, 'cb4', 'd:1.2:1', 100);
    const afterDelete = transport.messages.get(100)!;
    expect(afterDelete.text).toBe('Saved (6) · Page 2/2');
    expect(afterDelete.keyboard[0].map((b) => b.text)).toEqual(['1.1']);

    // Delete 1.1 -> page clamps automatically back to page 0 (Page 1/1)
    await service.handleCallback(30, 30, 'cb5', 'd:1.1:1', 100);
    const afterSecondDelete = transport.messages.get(100)!;
    expect(afterSecondDelete.text).toBe('Saved (5) · Page 1/1');
  });

  it('validates short callback data strings safely', () => {
    expect(parseCallbackData('r')).toEqual({ type: 'reroll' });
    expect(parseCallbackData('s:12.18')).toEqual({ type: 'save', ref: '12.18' });
    expect(parseCallbackData('v:4.3:2')).toEqual({ type: 'view', ref: '4.3', page: 2 });
    expect(parseCallbackData('bad:payload')).toBeNull();
    expect(parseCallbackData('l:-1')).toBeNull();
    expect(parseCallbackData('x'.repeat(65))).toBeNull();
  });
});
