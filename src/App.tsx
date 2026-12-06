import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, RotateCcw, Bookmark, Info, Trash2, ArrowLeft } from 'lucide-react';
import { createCorpusService } from './bot/corpus';
import { MemoryBotRepository } from './bot/memory-repository';
import {
  MeditationsBotService,
  type EditOutcome,
  type InlineKeyboardSpec,
  type TelegramTransport,
} from './bot/service';
import { getExclusionReasons } from './corpus/parser';
import { DEFAULT_FILTER_CONFIG } from './corpus/types';

interface SimulatedMessage {
  messageId: number;
  text: string;
  keyboard: InlineKeyboardSpec;
}

const DEMO_USER_ID = 1001;
const DEMO_CHAT_ID = 1001;

export default function App() {
  const corpus = useMemo(() => createCorpusService(DEFAULT_FILTER_CONFIG), []);
  const repoRef = useRef(new MemoryBotRepository());
  const nextMsgIdRef = useRef(1);
  const seqRef = useRef(1);

  const [activeTab, setActiveTab] = useState<'simulator' | 'corpus'>('simulator');
  const [message, setMessage] = useState<SimulatedMessage | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bagRemaining, setBagRemaining] = useState<number>(corpus.poolRefs.length);
  const [savedCount, setSavedCount] = useState<number>(0);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const service = useMemo(() => {
    const transport: TelegramTransport = {
      async sendMessage(_chatId, text, keyboard) {
        const messageId = nextMsgIdRef.current++;
        setMessage({ messageId, text, keyboard });
        return { messageId };
      },
      async editMessageText(_chatId, messageId, text, keyboard): Promise<EditOutcome> {
        setMessage((prev) => {
          if (!prev || prev.messageId !== messageId) return { messageId, text, keyboard };
          return { messageId, text, keyboard };
        });
        return 'edited';
      },
      async editMessageReplyMarkup(_chatId, messageId, keyboard): Promise<EditOutcome> {
        setMessage((prev) => (prev ? { ...prev, messageId, keyboard } : prev));
        return 'edited';
      },
      async answerCallbackQuery(_id, text) {
        if (text) showToast(text);
      },
    };
    return new MeditationsBotService(repoRef.current, corpus, transport, 'en');
  }, [corpus, showToast]);

  const refreshCounts = useCallback(async () => {
    const saved = await repoRef.current.listSaved(DEMO_USER_ID, 0, 1000);
    setSavedCount(saved.total);
  }, []);

  const triggerStart = useCallback(async () => {
    await service.handleStart(DEMO_USER_ID, DEMO_CHAT_ID);
    setBagRemaining((prev) => (prev <= 1 ? corpus.poolRefs.length - 1 : prev - 1));
    await refreshCounts();
  }, [service, corpus.poolRefs.length, refreshCounts]);

  const triggerAbout = useCallback(async () => {
    await service.handleAbout(DEMO_USER_ID, DEMO_CHAT_ID);
  }, [service]);

  const triggerCallback = useCallback(
    async (callbackData: string) => {
      const cbId = `cb_${seqRef.current++}`;
      await service.handleCallback(
        DEMO_USER_ID,
        DEMO_CHAT_ID,
        cbId,
        callbackData,
        message?.messageId
      );
      if (callbackData === 'r') {
        setBagRemaining((prev) => (prev <= 1 ? corpus.poolRefs.length - 1 : prev - 1));
      }
      await refreshCounts();
    },
    [service, message?.messageId, corpus.poolRefs.length, refreshCounts]
  );

  useEffect(() => {
    void triggerStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const excludedChapters = useMemo(
    () =>
      corpus.corpus.chapters
        .map((ch) => ({
          ch,
          reasons: getExclusionReasons(ch, DEFAULT_FILTER_CONFIG),
        }))
        .filter((entry) => entry.reasons.length > 0),
    [corpus]
  );

  const stats = corpus.corpus.metadata.buildStats;

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-stone-900">
              Τὰ εἰς ἑαυτόν · Telegram Bot Preview
            </h1>
            <p className="text-xs text-stone-500">
              Single-message Cloudflare Worker + D1 simulator ({stats.defaultPoolCount}/
              {stats.totalChapters} chapters active)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'simulator'
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              Bot Simulator
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('corpus')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'corpus'
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              Corpus Stats
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {activeTab === 'simulator' ? (
          <div className="mx-auto max-w-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs text-stone-600">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void triggerStart()}
                  className="inline-flex items-center gap-1 rounded bg-stone-100 px-2.5 py-1 font-mono text-stone-800 hover:bg-stone-200"
                >
                  /start
                </button>
                <button
                  type="button"
                  onClick={() => void triggerAbout()}
                  className="inline-flex items-center gap-1 rounded bg-stone-100 px-2.5 py-1 font-mono text-stone-800 hover:bg-stone-200"
                >
                  /about
                </button>
              </div>
              <div className="flex items-center gap-3 text-stone-500">
                <span>Msg #{message?.messageId ?? '—'}</span>
                <span>Bag: {bagRemaining}</span>
                <span>Saved: {savedCount}</span>
              </div>
            </div>

            {toast && (
              <div className="rounded-md bg-stone-900 px-3 py-1.5 text-center text-xs font-medium text-white shadow-sm">
                {toast}
              </div>
            )}

            {message && (
              <div className="space-y-1.5">
                <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                  <pre className="whitespace-pre-wrap font-serif text-[16px] leading-relaxed text-stone-900">
                    {message.text}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  {message.keyboard.map((row, rIdx) => (
                    <div key={rIdx} className="flex gap-1.5">
                      {row.map((btn) => (
                        <button
                          key={btn.callbackData}
                          type="button"
                          onClick={() => void triggerCallback(btn.callbackData)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-800 shadow-xs transition hover:bg-stone-50 active:scale-[0.99]"
                        >
                          {btn.text === 'Reroll' && <RotateCcw className="h-3.5 w-3.5" />}
                          {(btn.text === 'Save' || btn.text === 'Unsave') && (
                            <Bookmark
                              className={`h-3.5 w-3.5 ${
                                btn.text === 'Unsave' ? 'fill-stone-800' : ''
                              }`}
                            />
                          )}
                          {btn.text === 'Saved' && <BookOpen className="h-3.5 w-3.5" />}
                          {btn.text === 'Delete' && <Trash2 className="h-3.5 w-3.5" />}
                          {btn.text === 'Back' && <ArrowLeft className="h-3.5 w-3.5" />}
                          <span>{btn.text}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="flex items-start gap-1.5 text-xs text-stone-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Every inline action and /about edits the single active message in place; /start
                issues a new main message and updates the stored message ID.
              </span>
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="text-xs text-stone-500">Total Chapters</div>
                <div className="mt-1 text-2xl font-semibold">{stats.totalChapters}</div>
                <div className="mt-1 text-xs text-stone-500">12 Books (12.17/12.18 split)</div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="text-xs text-stone-500">Default Random Pool</div>
                <div className="mt-1 text-2xl font-semibold">{stats.defaultPoolCount}</div>
                <div className="mt-1 text-xs text-stone-500">
                  {stats.defaultExcludedCounts.totalExcluded} excluded by default
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="text-xs text-stone-500">Length Range</div>
                <div className="mt-1 text-2xl font-semibold">
                  {stats.minChapterLength}–{stats.maxChapterLength}
                </div>
                <div className="mt-1 text-xs text-stone-500">
                  Max Telegram msg: {stats.maxMessageLength} / 4096 chars
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-stone-800">Chapters per Book</h2>
              <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-12">
                {stats.bookChapterCounts.map((count, idx) => (
                  <div
                    key={idx}
                    className="rounded border border-stone-200 bg-stone-50 p-2 text-center"
                  >
                    <div className="text-[11px] text-stone-500">Bk {idx + 1}</div>
                    <div className="text-sm font-semibold">{count}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-stone-800">
                Default Excluded Chapters ({excludedChapters.length})
              </h2>
              <div className="mt-3 divide-y divide-stone-100 text-xs">
                {excludedChapters.map(({ ch, reasons }) => (
                  <div key={ch.ref} className="flex items-start justify-between gap-4 py-2">
                    <div>
                      <span className="font-mono font-semibold text-stone-800">{ch.ref}</span>
                      <span className="ml-2 text-stone-500">({ch.length} chars)</span>
                      <p className="mt-0.5 line-clamp-1 font-serif text-stone-600">{ch.text}</p>
                    </div>
                    <span className="shrink-0 rounded bg-stone-100 px-2 py-0.5 font-mono text-[11px] text-stone-700">
                      {reasons.join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
