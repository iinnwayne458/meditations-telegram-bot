import {
  ChapterFlags,
  CorpusFilterConfig,
  CorpusMetadata,
  DEFAULT_FILTER_CONFIG,
  MeditationsChapter,
  MeditationsCorpus,
} from './types';

export const EXPECTED_BOOK_CHAPTER_COUNTS = [17, 17, 16, 51, 36, 59, 75, 61, 42, 38, 39, 36];
export const EXPECTED_TOTAL_CHAPTERS = 487;
export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

const SPLIT_12_17_MARKER = '<del>ιη′</del>';
const SPLIT_12_17_BEFORE_ANCHOR = 'ἡ γὰρ ὁρμή σου ἔστω';
const SPLIT_12_18_AFTER_ANCHOR = 'εἰς τὸ πᾶν ἀεὶ ὁρᾶν';

interface XmlElement {
  tag: string;
  attrs: Record<string, string>;
  innerXml: string;
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

/**
 * Extracts direct or matching div elements at the current nesting depth.
 * Using an explicit tag depth scanner avoids regex backtracking pitfalls on nested <div> blocks.
 */
function extractDivChildren(
  xml: string,
  subtypeFilter?: string
): XmlElement[] {
  const results: XmlElement[] = [];
  const tagRegex = /<\/?div\b([^>]*)>/g;
  let depth = 0;
  let activeStart = -1;
  let activeInnerStart = -1;
  let activeAttrs: Record<string, string> | null = null;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(xml)) !== null) {
    const token = match[0];
    const isClosing = token.startsWith('</');
    const isSelfClosing = token.endsWith('/>');

    if (!isClosing) {
      const attrs = parseAttributes(match[1] ?? '');
      if (depth === 0) {
        if (!subtypeFilter || attrs.subtype === subtypeFilter) {
          activeStart = match.index;
          activeInnerStart = match.index + token.length;
          activeAttrs = attrs;
        }
      }
      if (!isSelfClosing) {
        depth += 1;
      }
    } else {
      depth -= 1;
      if (depth < 0) {
        throw new Error('Malformed XML: unexpected closing </div>');
      }
      if (depth === 0 && activeStart !== -1 && activeAttrs) {
        results.push({
          tag: 'div',
          attrs: activeAttrs,
          innerXml: xml.slice(activeInnerStart, match.index),
        });
        activeStart = -1;
        activeInnerStart = -1;
        activeAttrs = null;
      }
    }
  }

  if (depth !== 0) {
    throw new Error('Malformed XML: unclosed <div> element');
  }

  return results;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripDeletedTags(xml: string): string {
  // Handle nested <del> safely if any ever appear
  let current = xml;
  let prev: string;
  do {
    prev = current;
    current = current.replace(/<del\b[^>]*>[\s\S]*?<\/del>/g, '');
  } while (current !== prev);
  return current;
}

function replaceLineBreaks(xml: string): string {
  // Join mid-word line breaks (e.g. τ<lb/>λῆναι in 7.51) without inserting a space,
  // while replacing all other <lb/> tags with a space boundary.
  return xml
    .replace(/(?<=\p{L})<lb\b[^>]*\/>(?=\p{L})/gu, '')
    .replace(/<lb\b[^>]*\/>/g, ' ');
}

export function normalizeGreekText(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/\u02BC/g, '\u2019') // ʼ -> ’
    .replace(/\u02BD/g, '\u2018') // ʽ -> ‘
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC');
}

function extractTextFromSectionXml(sectionInnerXml: string): string {
  const withoutDel = stripDeletedTags(sectionInnerXml);
  const withLineBreaks = replaceLineBreaks(withoutDel);

  const paragraphs: string[] = [];
  const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(withLineBreaks)) !== null) {
    // Keep <add> and <quote> inner text, strip all remaining XML tags
    const plain = pMatch[1].replace(/<[^>]+>/g, '');
    const normalized = normalizeGreekText(plain);
    if (normalized.length > 0) {
      paragraphs.push(normalized);
    }
  }

  if (paragraphs.length === 0) {
    const fallback = normalizeGreekText(withLineBreaks.replace(/<[^>]+>/g, ''));
    return fallback;
  }

  return paragraphs.join(' ');
}

function splitChapter12_17And18(chapterInnerXml: string): [string, string] {
  const markerIndex = chapterInnerXml.indexOf(SPLIT_12_17_MARKER);
  if (markerIndex === -1) {
    throw new Error(`Expected split marker ${SPLIT_12_17_MARKER} not found in Book 12, Chapter 17`);
  }

  const rawPart1 = chapterInnerXml.slice(0, markerIndex);
  const rawPart2 = chapterInnerXml.slice(markerIndex + SPLIT_12_17_MARKER.length);

  // Reconstruct clean section XML fragments for both halves
  const text1 = normalizeGreekText(
    replaceLineBreaks(stripDeletedTags(rawPart1)).replace(/<[^>]+>/g, '')
  );
  const text2 = normalizeGreekText(
    replaceLineBreaks(stripDeletedTags(rawPart2)).replace(/<[^>]+>/g, '')
  );

  if (!text1.endsWith(SPLIT_12_17_BEFORE_ANCHOR)) {
    throw new Error(
      `12.17 split verification failed: expected ending "${SPLIT_12_17_BEFORE_ANCHOR}", got "${text1.slice(-40)}"`
    );
  }
  if (!text2.startsWith(SPLIT_12_18_AFTER_ANCHOR)) {
    throw new Error(
      `12.18 split verification failed: expected start "${SPLIT_12_18_AFTER_ANCHOR}", got "${text2.slice(0, 40)}"`
    );
  }

  return [text1, text2];
}

export function detectChapterFlags(ref: string, text: string): ChapterFlags {
  return {
    missingWord: ref === '1.14' || /τῆς\s*·/.test(text),
    ellipsis: /\.\s*\.\s*\./.test(text) || text.includes('…'),
    obelus: text.includes('†'),
  };
}

export function getExclusionReasons(
  chapter: MeditationsChapter,
  config: CorpusFilterConfig = DEFAULT_FILTER_CONFIG
): string[] {
  const reasons: string[] = [];
  if (config.excludeMissingWord && chapter.flags.missingWord) {
    reasons.push('missing_word');
  }
  if (config.excludeEllipsis && chapter.flags.ellipsis) {
    reasons.push('ellipsis');
  }
  if (config.excludeObelus && chapter.flags.obelus) {
    reasons.push('obelus');
  }
  if (chapter.length < config.minLength) {
    reasons.push('too_short');
  }
  return reasons;
}

export function filterEligibleChapters(
  chapters: MeditationsChapter[],
  config: CorpusFilterConfig = DEFAULT_FILTER_CONFIG
): MeditationsChapter[] {
  return chapters.filter((ch) => getExclusionReasons(ch, config).length === 0);
}

export function formatPassageMessage(chapter: Pick<MeditationsChapter, 'text' | 'ref'>): string {
  return `${chapter.text}\n${chapter.ref}`;
}

export function parseMeditationsXml(
  xmlContent: string,
  filterConfig: CorpusFilterConfig = DEFAULT_FILTER_CONFIG
): MeditationsCorpus {
  const editionMatch = /<div\b[^>]*type="edition"[^>]*>([\s\S]*)<\/div>\s*<\/body>/m.exec(
    xmlContent
  );
  if (!editionMatch) {
    throw new Error('Could not locate <div type="edition"> in TEI XML');
  }

  const bookDivs = extractDivChildren(editionMatch[1], 'book');
  if (bookDivs.length !== 12) {
    throw new Error(`Expected 12 books, found ${bookDivs.length}`);
  }

  const chapters: MeditationsChapter[] = [];
  const bookChapterCounts: number[] = [];

  for (let bIdx = 0; bIdx < bookDivs.length; bIdx += 1) {
    const bookDiv = bookDivs[bIdx];
    const bookNum = Number(bookDiv.attrs.n);
    if (bookNum !== bIdx + 1) {
      throw new Error(`Expected book ${bIdx + 1}, found n="${bookDiv.attrs.n}"`);
    }

    const chapterDivs = extractDivChildren(bookDiv.innerXml, 'chapter');
    const bookChapters: Array<{ chapterNum: number; text: string }> = [];

    for (const chDiv of chapterDivs) {
      const chNum = Number(chDiv.attrs.n);
      if (!Number.isInteger(chNum) || chNum <= 0) {
        throw new Error(`Invalid chapter number "${chDiv.attrs.n}" in book ${bookNum}`);
      }

      if (bookNum === 12 && chNum === 17 && chDiv.innerXml.includes(SPLIT_12_17_MARKER)) {
        const [text17, text18] = splitChapter12_17And18(chDiv.innerXml);
        bookChapters.push({ chapterNum: 17, text: text17 });
        bookChapters.push({ chapterNum: 18, text: text18 });
        continue;
      }

      const sectionDivs = extractDivChildren(chDiv.innerXml, 'section');
      const sectionTexts =
        sectionDivs.length > 0
          ? sectionDivs.map((sec) => extractTextFromSectionXml(sec.innerXml)).filter(Boolean)
          : [extractTextFromSectionXml(chDiv.innerXml)];

      const combinedText = normalizeGreekText(sectionTexts.join(' '));
      bookChapters.push({ chapterNum: chNum, text: combinedText });
    }

    const expectedCount = EXPECTED_BOOK_CHAPTER_COUNTS[bIdx];
    if (bookChapters.length !== expectedCount) {
      throw new Error(
        `Book ${bookNum} chapter count mismatch: expected ${expectedCount}, got ${bookChapters.length}`
      );
    }

    for (let i = 0; i < bookChapters.length; i += 1) {
      if (bookChapters[i].chapterNum !== i + 1) {
        throw new Error(
          `Book ${bookNum} chapter numbering gap at index ${i}: expected ${i + 1}, got ${bookChapters[i].chapterNum}`
        );
      }

      const ref = `${bookNum}.${bookChapters[i].chapterNum}`;
      const text = bookChapters[i].text;
      const fullMessageLength = formatPassageMessage({ ref, text }).length;

      if (fullMessageLength > TELEGRAM_MAX_MESSAGE_LENGTH) {
        throw new Error(
          `Chapter ${ref} exceeds Telegram 4096 char limit (${fullMessageLength} chars)`
        );
      }

      chapters.push({
        ref,
        book: bookNum,
        chapter: bookChapters[i].chapterNum,
        text,
        length: text.length,
        flags: detectChapterFlags(ref, text),
      });
    }

    bookChapterCounts.push(bookChapters.length);
  }

  if (chapters.length !== EXPECTED_TOTAL_CHAPTERS) {
    throw new Error(
      `Total chapter count mismatch: expected ${EXPECTED_TOTAL_CHAPTERS}, got ${chapters.length}`
    );
  }

  let missingWordCount = 0;
  let ellipsisCount = 0;
  let obelusCount = 0;
  let tooShortCount = 0;
  let defaultPoolCount = 0;
  let minChapterLength = Number.POSITIVE_INFINITY;
  let maxChapterLength = 0;
  let maxMessageLength = 0;

  for (const ch of chapters) {
    minChapterLength = Math.min(minChapterLength, ch.length);
    maxChapterLength = Math.max(maxChapterLength, ch.length);
    maxMessageLength = Math.max(maxMessageLength, formatPassageMessage(ch).length);

    if (ch.flags.missingWord) missingWordCount += 1;
    if (ch.flags.ellipsis) ellipsisCount += 1;
    if (ch.flags.obelus) obelusCount += 1;
    if (ch.length < filterConfig.minLength) tooShortCount += 1;
    if (getExclusionReasons(ch, filterConfig).length === 0) {
      defaultPoolCount += 1;
    }
  }

  const metadata: CorpusMetadata = {
    title: 'Τὰ εἰς ἑαυτόν (Meditations / Ad Se Ipsum)',
    author: 'Marcus Aurelius',
    editor: 'Jan Hendrik Leopold',
    edition: 'M. Antoninus Imperator Ad Se Ipsum, Teubner / Oxford, 1908',
    source: 'Perseus Digital Library',
    sourceId: 'urn:cts:greekLit:tlg0562.tlg001.perseus-grc2',
    license: 'Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    perseusUrl: 'https://www.perseus.tufts.edu/',
    modifications: [
      'Removed <del> editorial deletions and kept <add> editorial supplements.',
      'Joined multi-section chapters with a single space and collapsed redundant whitespace.',
      'Normalized apostrophes/quotes (U+02BC -> U+2019, U+02BD -> U+2018) and applied Unicode NFC without altering Greek spelling.',
      'Split merged chapters 12.17 and 12.18 at the <del>ιη′</del> marker prior to "εἰς τὸ πᾶν ἀεὶ ὁρᾶν".',
      'Flagged 1.14 (missing word), ellipsis passages (. . .), obelus passages (†), and short chapters (< 40 chars) for default pool exclusion.',
    ],
    knownDataIssues: [
      {
        ref: '1.14',
        issue: 'Missing word after "ἐν τῇ τιμῇ τῆς ·" in Leopold 1908 Perseus XML.',
        resolution: 'Preserved verbatim without inventing text; excluded from default random pool.',
      },
      {
        ref: '3.4',
        issue: 'Contains critical obelus (†) indicating corrupt/uncertain text ("πρὸς ἐνέργειαν † ἔχει").',
        resolution: 'Excluded from default random pool (configurable via EXCLUDE_OBELUS).',
      },
      {
        ref: '4.18',
        issue: 'Contains critical obelus (†) indicating corrupt/uncertain text ("ὅσιον ἢ † κατὰ τὸν ἀγαθὸν·").',
        resolution: 'Excluded from default random pool (configurable via EXCLUDE_OBELUS).',
      },
      {
        ref: '7.51',
        issue: 'Contains textual lacuna ellipsis (". . .") and mid-word line break "τ<lb/>λῆναι".',
        resolution: 'Joined mid-word line break into "τλῆναι"; excluded from default random pool (configurable via EXCLUDE_ELLIPSIS).',
      },
      {
        ref: '8.31',
        issue: 'Contains textual lacuna ellipsis (". . .") after "εἶτα ἔπιθι τὰς ἄλλας".',
        resolution: 'Excluded from default random pool (configurable via EXCLUDE_ELLIPSIS).',
      },
      {
        ref: '9.3',
        issue: 'Contains textual lacuna ellipsis (". . .") in "οὐκέτι ἔσται ἡ . . . ἐμπεφυρμένη.".',
        resolution: 'Excluded from default random pool (configurable via EXCLUDE_ELLIPSIS).',
      },
      {
        ref: '1.17, 2.17',
        issue: 'Include traditional book subscription colophons (<p rend="center">Τὰ ἐν Κουάδοις..., Τὰ ἐν Καρνούντῳ.).',
        resolution: 'Retained verbatim from the Perseus XML section text.',
      },
    ],
    buildStats: {
      totalChapters: chapters.length,
      bookChapterCounts,
      maxMessageLength,
      minChapterLength,
      maxChapterLength,
      defaultPoolCount,
      defaultExcludedCounts: {
        missingWord: missingWordCount,
        ellipsis: ellipsisCount,
        obelus: obelusCount,
        tooShort: tooShortCount,
        totalExcluded: chapters.length - defaultPoolCount,
      },
    },
  };

  return { metadata, chapters };
}
