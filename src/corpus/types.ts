export interface CorpusFilterConfig {
  excludeMissingWord: boolean;
  excludeEllipsis: boolean;
  excludeObelus: boolean;
  minLength: number;
}

export const DEFAULT_FILTER_CONFIG: CorpusFilterConfig = {
  excludeMissingWord: true,
  excludeEllipsis: true,
  excludeObelus: true,
  minLength: 40,
};

export interface ChapterFlags {
  missingWord: boolean;
  ellipsis: boolean;
  obelus: boolean;
}

export interface MeditationsChapter {
  ref: string;
  book: number;
  chapter: number;
  text: string;
  length: number;
  flags: ChapterFlags;
}

export interface CorpusMetadata {
  title: string;
  author: string;
  editor: string;
  edition: string;
  source: string;
  sourceId: string;
  license: string;
  licenseUrl: string;
  perseusUrl: string;
  modifications: string[];
  knownDataIssues: Array<{
    ref: string;
    issue: string;
    resolution: string;
  }>;
  buildStats: {
    totalChapters: number;
    bookChapterCounts: number[];
    maxMessageLength: number;
    minChapterLength: number;
    maxChapterLength: number;
    defaultPoolCount: number;
    defaultExcludedCounts: {
      missingWord: number;
      ellipsis: number;
      obelus: number;
      tooShort: number;
      totalExcluded: number;
    };
  };
}

export interface MeditationsCorpus {
  metadata: CorpusMetadata;
  chapters: MeditationsChapter[];
}
