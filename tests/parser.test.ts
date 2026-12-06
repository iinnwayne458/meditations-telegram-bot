import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_BOOK_CHAPTER_COUNTS,
  EXPECTED_TOTAL_CHAPTERS,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  filterEligibleChapters,
  formatPassageMessage,
  getExclusionReasons,
  normalizeGreekText,
  parseMeditationsXml,
} from '../src/corpus/parser';
import { DEFAULT_FILTER_CONFIG } from '../src/corpus/types';

const XML_PATH = path.resolve(
  __dirname,
  '../public/assets/aistudio/tlg0562.tlg001.perseus-grc2_7e5017cb.xml'
);

describe('Perseus XML parser & corpus validation', () => {
  const xmlContent = fs.readFileSync(XML_PATH, 'utf8');
  const corpus = parseMeditationsXml(xmlContent, DEFAULT_FILTER_CONFIG);

  it('parses exact chapter counts per book and 487 total chapters', () => {
    expect(corpus.metadata.buildStats.bookChapterCounts).toEqual(EXPECTED_BOOK_CHAPTER_COUNTS);
    expect(corpus.chapters).toHaveLength(EXPECTED_TOTAL_CHAPTERS);
  });

  it('splits 12.17 and 12.18 cleanly at the <del>ιη′</del> marker', () => {
    const c17 = corpus.chapters.find((c) => c.ref === '12.17');
    const c18 = corpus.chapters.find((c) => c.ref === '12.18');
    expect(c17).toBeDefined();
    expect(c18).toBeDefined();
    expect(c17!.text).toBe('Εἰ μὴ καθήκει, μὴ πράξῃς· εἰ μὴ ἀληθές ἐστι, μὴ εἴπῃς. ἡ γὰρ ὁρμή σου ἔστω');
    expect(c18!.text.startsWith('εἰς τὸ πᾶν ἀεὶ ὁρᾶν, τί ἐστιν αὐτὸ ἐκεῖνο')).toBe(true);
  });

  it('keeps <add> supplements and strips <del> deletions', () => {
    const c1_13 = corpus.chapters.find((c) => c.ref === '1.13')!;
    expect(c1_13.text).toContain('πειρᾶσθαι ἀποκαθιστάναι');
    expect(c1_13.text).not.toContain('πειρᾶσθαι καὶ ἀποκαθιστάναι');

    const c2_2 = corpus.chapters.find((c) => c.ref === '2.2')!;
    expect(c2_2.text).not.toContain('ἄφες τὰ βιβλία');
    expect(c2_2.text).toContain('τὸ ἡγεμονικόν. τῶν μὲν σαρκίων καταφρόνησον');

    const c1_16 = corpus.chapters.find((c) => c.ref === '1.16')!;
    expect(c1_16.text).toContain('ὅ ἐστιν ἀνθρώπου');
  });

  it('joins multi-section chapters with a single space and normalizes quotes & NFC', () => {
    const c1_7 = corpus.chapters.find((c) => c.ref === '1.7')!;
    expect(c1_7.text).toContain('ἐπιδείκνυσθαι· καὶ τὸ ἀποστῆναι');

    for (const ch of corpus.chapters) {
      expect(ch.text).not.toMatch(/[\u02BC\u02BD]/);
      expect(ch.text).toBe(ch.text.normalize('NFC'));
      expect(ch.text).not.toMatch(/\s{2,}/);
      expect(formatPassageMessage(ch).length).toBeLessThanOrEqual(TELEGRAM_MAX_MESSAGE_LENGTH);
    }
  });

  it('normalizes ʼ and ʽ consistently', () => {
    expect(normalizeGreekText('  ʽθεῶν   βοηθῶνʼ  ')).toBe('‘θεῶν βοηθῶν’');
  });

  it('excludes 1.14, ellipsis, obelus, and <40-char chapters by default and respects config flags', () => {
    const eligible = filterEligibleChapters(corpus.chapters, DEFAULT_FILTER_CONFIG);
    expect(eligible).toHaveLength(474);

    const excludedRefs = corpus.chapters
      .filter((ch) => getExclusionReasons(ch, DEFAULT_FILTER_CONFIG).length > 0)
      .map((ch) => ch.ref);

    expect(excludedRefs).toEqual(
      expect.arrayContaining(['1.14', '3.4', '4.18', '7.51', '8.31', '9.3', '7.12', '11.31'])
    );

    const withEllipsisAndObelus = filterEligibleChapters(corpus.chapters, {
      ...DEFAULT_FILTER_CONFIG,
      excludeEllipsis: false,
      excludeObelus: false,
    });
    expect(withEllipsisAndObelus).toHaveLength(479);

    const allWithMin0 = filterEligibleChapters(corpus.chapters, {
      excludeMissingWord: false,
      excludeEllipsis: false,
      excludeObelus: false,
      minLength: 0,
    });
    expect(allWithMin0).toHaveLength(487);
  });

  it('fails if chapter count deviates from expected Perseus counts', () => {
    const brokenXml = xmlContent.replace(
      '<div type="textpart" subtype="chapter" xml:base="urn:cts:greekLit:tlg0562.tlg001.perseus-grc2:11" n="39">',
      '<!-- removed -->'
    );
    expect(() => parseMeditationsXml(brokenXml, DEFAULT_FILTER_CONFIG)).toThrow();
  });
});
