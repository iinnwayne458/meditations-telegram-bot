import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_FILTER_CONFIG } from '../src/corpus/types';
import { getExclusionReasons, parseMeditationsXml } from '../src/corpus/parser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_XML_PATH = path.join(
  ROOT_DIR,
  'public/assets/aistudio/tlg0562.tlg001.perseus-grc2_7e5017cb.xml'
);
const OUTPUT_JSON_PATH = path.join(ROOT_DIR, 'src/data/meditations.json');

function main() {
  const xmlPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_XML_PATH;
  if (!fs.existsSync(xmlPath)) {
    console.error(`XML source file not found: ${xmlPath}`);
    process.exit(1);
  }

  const xmlContent = fs.readFileSync(xmlPath, 'utf8');
  const corpus = parseMeditationsXml(xmlContent, DEFAULT_FILTER_CONFIG);

  fs.mkdirSync(path.dirname(OUTPUT_JSON_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_JSON_PATH, `${JSON.stringify(corpus, null, 2)}\n`, 'utf8');

  const stats = corpus.metadata.buildStats;
  const shortChapters = corpus.chapters
    .filter((ch) => ch.length < DEFAULT_FILTER_CONFIG.minLength)
    .map((ch) => `${ch.ref} (${ch.length} chars)`);

  const excludedAll = corpus.chapters
    .map((ch) => ({
      ref: ch.ref,
      length: ch.length,
      reasons: getExclusionReasons(ch, DEFAULT_FILTER_CONFIG),
    }))
    .filter((item) => item.reasons.length > 0);

  console.log('=== Meditations Corpus Build Report ===');
  console.log(`Source XML: ${path.relative(ROOT_DIR, xmlPath)}`);
  console.log(`Output JSON: ${path.relative(ROOT_DIR, OUTPUT_JSON_PATH)}`);
  console.log(`Total chapters: ${stats.totalChapters}`);
  console.log(`Chapters per book: ${stats.bookChapterCounts.join(', ')}`);
  console.log(`Min chapter length: ${stats.minChapterLength} chars`);
  console.log(`Max chapter length: ${stats.maxChapterLength} chars (max Telegram msg: ${stats.maxMessageLength} chars)`);
  console.log(`Default eligible pool: ${stats.defaultPoolCount} chapters`);
  console.log(`Default excluded total: ${stats.defaultExcludedCounts.totalExcluded} chapters`);
  console.log(`  - missing_word: ${stats.defaultExcludedCounts.missingWord}`);
  console.log(`  - ellipsis:     ${stats.defaultExcludedCounts.ellipsis}`);
  console.log(`  - obelus:       ${stats.defaultExcludedCounts.obelus}`);
  console.log(`  - too_short:    ${stats.defaultExcludedCounts.tooShort} [${shortChapters.join(', ')}]`);
  console.log('Excluded refs breakdown:');
  for (const item of excludedAll) {
    console.log(`  * ${item.ref} (${item.length} chars): ${item.reasons.join(', ')}`);
  }
}

main();
