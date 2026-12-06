import corpusJson from '../data/meditations.json';
import { filterEligibleChapters, formatPassageMessage } from '../corpus/parser';
import {
  CorpusFilterConfig,
  DEFAULT_FILTER_CONFIG,
  MeditationsChapter,
  MeditationsCorpus,
} from '../corpus/types';

export interface CorpusService {
  readonly corpus: MeditationsCorpus;
  readonly filterConfig: CorpusFilterConfig;
  readonly poolRefs: string[];
  getChapter(ref: string): MeditationsChapter | undefined;
  formatPassage(ref: string): string | undefined;
}

function parseBoolFlag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return fallback;
}

function parseIntSetting(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function filterConfigFromEnv(env?: {
  EXCLUDE_MISSING_WORD?: string;
  EXCLUDE_ELLIPSIS?: string;
  EXCLUDE_OBELUS?: string;
  MIN_CHAPTER_LENGTH?: string;
}): CorpusFilterConfig {
  return {
    excludeMissingWord: parseBoolFlag(
      env?.EXCLUDE_MISSING_WORD,
      DEFAULT_FILTER_CONFIG.excludeMissingWord
    ),
    excludeEllipsis: parseBoolFlag(env?.EXCLUDE_ELLIPSIS, DEFAULT_FILTER_CONFIG.excludeEllipsis),
    excludeObelus: parseBoolFlag(env?.EXCLUDE_OBELUS, DEFAULT_FILTER_CONFIG.excludeObelus),
    minLength: parseIntSetting(env?.MIN_CHAPTER_LENGTH, DEFAULT_FILTER_CONFIG.minLength),
  };
}

export function createCorpusService(
  filterConfig: CorpusFilterConfig = DEFAULT_FILTER_CONFIG
): CorpusService {
  const corpus = corpusJson as MeditationsCorpus;
  const byRef = new Map<string, MeditationsChapter>();
  for (const ch of corpus.chapters) {
    byRef.set(ch.ref, ch);
  }

  const eligible = filterEligibleChapters(corpus.chapters, filterConfig);
  const poolRefs = eligible.map((ch) => ch.ref);

  return {
    corpus,
    filterConfig,
    poolRefs,
    getChapter(ref: string) {
      return byRef.get(ref);
    },
    formatPassage(ref: string) {
      const ch = byRef.get(ref);
      return ch ? formatPassageMessage(ch) : undefined;
    },
  };
}
