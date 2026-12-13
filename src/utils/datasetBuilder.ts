import wkKanjiRaw from '../data/wkKanji.json';
import wkBunproVocabRaw from '../data/wkBunproVocab.json';
import bunproExtraVocabRaw from '../data/bunproExtraVocab.json';
import tatoebaPoolRaw from '../data/tatoebaPool.json';
import nadeshikoPoolRaw from '../data/nadeshikoPool.json';
import immersionKitPoolRaw from '../data/immersionKitPool.json';
import { SAMPLE_CARDS } from '../data/sampleCards';
import {
  CardSentence,
  FlashcardData,
  SRSCardState,
  SentenceSegment,
  SentenceUnit,
  TranslationSegment,
  WKBunproVocabEntry,
  WKKanjiEntry,
} from '../types/flashcard';
import { TEST_REVIEWABLE_STAGES, createSeededReviewState } from './srs';

export const WK_KANJI: Record<string, WKKanjiEntry> = wkKanjiRaw as Record<string, WKKanjiEntry>;
export const WK_BUNPRO_VOCAB: WKBunproVocabEntry[] = wkBunproVocabRaw as WKBunproVocabEntry[];
export const BUNPRO_EXTRA_VOCAB: WKBunproVocabEntry[] = bunproExtraVocabRaw as WKBunproVocabEntry[];

// Each entry in tatoebaPoolRaw is [surfaceForm, transcriptionMarkup, englishTranslation]
type RawTatoebaTuple = [string, string, string];
const TATOEBA_POOL: Record<string, RawTatoebaTuple[]> =
  tatoebaPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const NADESHIKO_POOL: Record<string, RawTatoebaTuple[]> =
  nadeshikoPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const IMMERSIONKIT_POOL: Record<string, RawTatoebaTuple[]> =
  immersionKitPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;

// Index curated natural Level 1 sentences by "kanji・reading" and by "targetWord"
const CURATED_BY_ID = new Map<string, (typeof SAMPLE_CARDS)[number][]>();
const CURATED_BY_WORD = new Map<string, (typeof SAMPLE_CARDS)[number]>();

for (const card of SAMPLE_CARDS) {
  const id = `${card.kanji}・${card.kanjiReading}`;
  const list = CURATED_BY_ID.get(id) ?? [];
  list.push(card);
  CURATED_BY_ID.set(id, list);
  if (!CURATED_BY_WORD.has(card.targetWord)) {
    CURATED_BY_WORD.set(card.targetWord, card);
  }
}

export function katakanaToHiragana(input: string): string {
  return input.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function cleanReadingStem(raw: string): string {
  const hira = katakanaToHiragana(raw).replace(/-/g, '');
  const dotIdx = hira.indexOf('.');
  return dotIdx >= 0 ? hira.slice(0, dotIdx) : hira;
}

const RENDAKU_MAP: Record<string, string> = {
  か: 'が', き: 'ぎ', く: 'ぐ', け: 'げ', こ: 'ご',
  さ: 'ざ', し: 'じ', す: 'ず', せ: 'ぜ', そ: 'ぞ',
  た: 'だ', ち: 'ぢ', つ: 'づ', て: 'で', と: 'ど',
  は: 'ば', ひ: 'び', ふ: 'ぶ', へ: 'べ', ほ: 'ぼ',
};

interface ReadingCandidate {
  match: string;
  base: string;
  isExact: boolean;
}

function expandWithRendaku(stem: string): ReadingCandidate[] {
  if (!stem) return [];
  const res: ReadingCandidate[] = [{ match: stem, base: stem, isExact: true }];
  const first = stem[0];
  if (RENDAKU_MAP[first]) {
    res.push({ match: RENDAKU_MAP[first] + stem.slice(1), base: stem, isExact: false });
  }
  if (first === 'は') res.push({ match: 'ぱ' + stem.slice(1), base: stem, isExact: false });
  if (first === 'ひ') res.push({ match: 'ぴ' + stem.slice(1), base: stem, isExact: false });
  if (first === 'ふ') res.push({ match: 'ぷ' + stem.slice(1), base: stem, isExact: false });
  if (first === 'へ') res.push({ match: 'ぺ' + stem.slice(1), base: stem, isExact: false });
  if (first === 'ほ') res.push({ match: 'ぽ' + stem.slice(1), base: stem, isExact: false });
  if (/[ちつくき]$/.test(stem)) {
    res.push({ match: stem.slice(0, -1) + 'っ', base: stem, isExact: false });
  }
  return res;
}

interface DecomposedKanji {
  kanji: string;
  reading: string;
  isExact: boolean;
}

function decomposeWord(word: string, rawReading: string): DecomposedKanji[] | null {
  const chars = Array.from(word);
  const reading = katakanaToHiragana(rawReading);

  function dp(ci: number, ri: number): DecomposedKanji[] | null {
    if (ci === chars.length && ri === reading.length) return [];
    if (ci === chars.length || ri > reading.length) return null;

    const ch = chars[ci];
    const kEntry = WK_KANJI[ch];

    if (!kEntry) {
      const chHira = katakanaToHiragana(ch);
      if (reading.startsWith(chHira, ri)) {
        return dp(ci + 1, ri + chHira.length);
      }
      return null;
    }

    const candidates = [
      ...kEntry.on.map(cleanReadingStem).filter(Boolean).flatMap(expandWithRendaku),
      ...kEntry.kun.map(cleanReadingStem).filter(Boolean).flatMap(expandWithRendaku),
    ].sort((a, b) => {
      if (b.match.length !== a.match.length) return b.match.length - a.match.length;
      return Number(b.isExact) - Number(a.isExact);
    });

    for (const cand of candidates) {
      if (reading.startsWith(cand.match, ri)) {
        const sub = dp(ci + 1, ri + cand.match.length);
        if (sub) {
          return [{ kanji: ch, reading: cand.base, isExact: cand.isExact }, ...sub];
        }
      }
    }

    return null;
  }

  return dp(0, 0);
}

const KANJI_CHAR_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf々]/;

function decomposeWithKana(word: string, rawReading: string): SentenceUnit[] | null {
  const chars = Array.from(word);
  const reading = katakanaToHiragana(rawReading);

  function dp(ci: number, ri: number): SentenceUnit[] | null {
    if (ci === chars.length && ri === reading.length) return [];
    if (ci === chars.length || ri > reading.length) return null;

    const ch = chars[ci];
    const kEntry = WK_KANJI[ch];

    if (!kEntry) {
      if (KANJI_CHAR_REGEX.test(ch)) return null;
      const chHira = katakanaToHiragana(ch);
      if (reading.startsWith(chHira, ri)) {
        const sub = dp(ci + 1, ri + chHira.length);
        if (sub) {
          return [{ text: ch, reading: chHira, isKanji: false }, ...sub];
        }
      }
      return null;
    }

    const candidates = [
      ...kEntry.on.map(cleanReadingStem).filter(Boolean).flatMap(expandWithRendaku),
      ...kEntry.kun.map(cleanReadingStem).filter(Boolean).flatMap(expandWithRendaku),
    ].sort((a, b) => {
      if (b.match.length !== a.match.length) return b.match.length - a.match.length;
      return Number(b.isExact) - Number(a.isExact);
    });

    for (const cand of candidates) {
      if (reading.startsWith(cand.match, ri)) {
        const sub = dp(ci + 1, ri + cand.match.length);
        if (sub) {
          return [
            {
              text: ch,
              reading: cand.match,
              cardId: `${ch}・${cand.base}`,
              isKanji: true,
            },
            ...sub,
          ];
        }
      }
    }

    return null;
  }

  return dp(0, 0);
}

function mergeAdjacentKanaUnits(units: SentenceUnit[]): SentenceUnit[] {
  const merged: SentenceUnit[] = [];
  for (const u of units) {
    const prev = merged[merged.length - 1];
    if (prev && !prev.isKanji && !u.isKanji) {
      prev.text += u.text;
      prev.reading += u.reading;
    } else {
      merged.push({ ...u });
    }
  }
  return merged;
}

export function buildUnitsForToken(
  text: string,
  reading?: string,
  perCharReadings?: string[]
): SentenceUnit[] {
  if (!reading || !KANJI_CHAR_REGEX.test(text)) {
    return [{ text, reading: katakanaToHiragana(reading ?? text), isKanji: false }];
  }

  const hiraReading = katakanaToHiragana(reading);
  const chars = Array.from(text);

  if (
    perCharReadings &&
    perCharReadings.length === chars.length &&
    chars.every((ch) => Boolean(WK_KANJI[ch]))
  ) {
    const units: SentenceUnit[] = chars.map((ch, idx) => {
      const subReading = katakanaToHiragana(perCharReadings[idx]);
      const single = decomposeWithKana(ch, subReading);
      if (single && single.length === 1 && single[0].cardId) {
        return {
          text: ch,
          reading: subReading,
          cardId: single[0].cardId,
          isKanji: true,
        };
      }
      return {
        text: ch,
        reading: subReading,
        cardId: `${ch}・${subReading}`,
        isKanji: true,
      };
    });
    return units;
  }

  const decomposed = decomposeWithKana(text, hiraReading);
  if (decomposed) {
    return mergeAdjacentKanaUnits(decomposed);
  }

  // Irregular compound or unrecognized reading stays a single kanji unit
  return [
    {
      text,
      reading: hiraReading,
      cardId: `${text}・${hiraReading}`,
      isKanji: true,
    },
  ];
}

export function ensureSegmentUnits(segment: SentenceSegment): SentenceUnit[] {
  if (segment.units && segment.units.length > 0) return segment.units;
  return buildUnitsForToken(segment.text, segment.reading);
}

function cleanGlossForSentence(gloss: string): string {
  return gloss.replace(/\s*\([^)]*\)/g, '').trim() || gloss;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightTargetInEnglish(english: string, rawGloss: string): TranslationSegment[] {
  const cleaned = cleanGlossForSentence(rawGloss);
  const baseTerms = cleaned
    .split(/[,;/]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const candidates: string[] = [];
  for (const term of baseTerms) {
    const bare = term.toLowerCase().startsWith('to ') ? term.slice(3).trim() : term;
    if (!bare) continue;
    candidates.push(bare);
    candidates.push(`${bare}s`, `${bare}es`, `${bare}ed`, `${bare}d`, `${bare}ing`);
    if (bare.endsWith('y')) candidates.push(`${bare.slice(0, -1)}ies`, `${bare.slice(0, -1)}ied`);
    if (bare.endsWith('e')) candidates.push(`${bare.slice(0, -1)}ing`);
  }

  candidates.sort((a, b) => b.length - a.length);

  for (const cand of candidates) {
    if (cand.length < 2) continue;
    const regex = new RegExp(`\\b(${escapeRegExp(cand)})\\b`, 'i');
    const match = regex.exec(english);
    if (match && typeof match.index === 'number') {
      const start = match.index;
      const end = start + match[0].length;
      const parts: TranslationSegment[] = [];
      if (start > 0) parts.push({ text: english.slice(0, start) });
      parts.push({ text: english.slice(start, end), isTarget: true });
      if (end < english.length) parts.push({ text: english.slice(end) });
      return parts;
    }
  }

  return [{ text: english }];
}

/**
 * Parses Tatoeba furigana markup like "[彼|かれ]は[入|い]り[口|くち]で..."
 * into SentenceSegments, marking the target surface form as `isTarget: true` with its full furigana reading.
 */
function parseTatoebaTranscription(
  transcription: string,
  targetSurface: string,
  fallbackReading: string
): { plain: string; segments: SentenceSegment[] } {
  interface RawTok {
    text: string;
    reading?: string;
    perCharReadings?: string[];
  }

  const tokens: RawTok[] = [];
  const regex = /\[([^|\]]+)\|([^\]]+)\]/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(transcription)) !== null) {
    if (m.index > lastIndex) {
      for (const ch of Array.from(transcription.slice(lastIndex, m.index))) {
        tokens.push({ text: ch });
      }
    }
    const baseText = m[1];
    const readings = m[2].split('|').filter(Boolean);
    const fullReading = readings.join('');
    tokens.push({ text: baseText, reading: fullReading, perCharReadings: readings });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < transcription.length) {
    for (const ch of Array.from(transcription.slice(lastIndex))) {
      tokens.push({ text: ch });
    }
  }

  const plain = tokens.map((t) => t.text).join('');
  const targetStart = plain.indexOf(targetSurface);

  if (targetStart < 0) {
    return {
      plain,
      segments: tokens.map((t) => ({
        text: t.text,
        reading: t.reading,
        units: buildUnitsForToken(t.text, t.reading, t.perCharReadings),
      })),
    };
  }

  const targetEnd = targetStart + targetSurface.length;
  const segments: SentenceSegment[] = [];
  let offset = 0;
  let targetReadingParts: string[] = [];
  let targetUnits: SentenceUnit[] = [];
  let inTarget = false;

  const flushTarget = () => {
    if (!inTarget) return;
    const combinedReading = targetReadingParts.join('') || fallbackReading;
    const units =
      targetUnits.length > 0
        ? mergeAdjacentKanaUnits(targetUnits)
        : buildUnitsForToken(targetSurface, combinedReading);
    segments.push({
      text: targetSurface,
      reading: combinedReading,
      isTarget: true,
      units,
    });
    targetReadingParts = [];
    targetUnits = [];
    inTarget = false;
  };

  for (const tok of tokens) {
    const tokStart = offset;
    const tokEnd = offset + tok.text.length;
    offset = tokEnd;

    if (tokEnd <= targetStart || tokStart >= targetEnd) {
      flushTarget();
      segments.push({
        text: tok.text,
        reading: tok.reading,
        units: buildUnitsForToken(tok.text, tok.reading, tok.perCharReadings),
      });
    } else {
      // Token overlaps targetSurface
      if (tokStart < targetStart) {
        const before = tok.text.slice(0, targetStart - tokStart);
        segments.push({
          text: before,
          units: buildUnitsForToken(before),
        });
      }
      inTarget = true;
      if (tokStart >= targetStart && tokEnd <= targetEnd) {
        const partReading = tok.reading ?? katakanaToHiragana(tok.text);
        targetReadingParts.push(partReading);
        targetUnits.push(...buildUnitsForToken(tok.text, tok.reading, tok.perCharReadings));
      } else {
        const sliceText = tok.text.slice(
          Math.max(0, targetStart - tokStart),
          Math.min(tok.text.length, targetEnd - tokStart)
        );
        const sliceReading = tok.reading ?? katakanaToHiragana(sliceText);
        targetReadingParts.push(sliceReading);
        targetUnits.push(...buildUnitsForToken(sliceText, sliceReading));
      }
      if (tokEnd > targetEnd) {
        flushTarget();
        const after = tok.text.slice(targetEnd - tokStart);
        segments.push({
          text: after,
          units: buildUnitsForToken(after),
        });
      }
    }
  }

  flushTarget();
  return { plain, segments };
}

function buildFallbackSentences(vocab: WKBunproVocabEntry): CardSentence[] {
  const gloss = cleanGlossForSentence(vocab.g);
  const pos = vocab.pos || 'n';

  if (pos === 'adj-i') {
    return [
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `これはとても${vocab.w}と感じた。`,
        segments: [
          { text: 'これはとても' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'と' },
          { text: '感', reading: 'かん' },
          { text: 'じた。' },
        ],
        translation: [
          { text: 'I felt that this was very ' },
          { text: gloss, isTarget: true },
          { text: '.' },
        ],
      },
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `思ったよりずっと${vocab.w}ですね。`,
        segments: [
          { text: '思', reading: 'おも' },
          { text: 'ったよりずっと' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'ですね。' },
        ],
        translation: [
          { text: 'It is much more ' },
          { text: gloss, isTarget: true },
          { text: ' than I thought.' },
        ],
      },
    ];
  }

  if (pos === 'adj-na') {
    return [
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `その場面はとても${vocab.w}だった。`,
        segments: [
          { text: 'その' },
          { text: '場面', reading: 'ばめん' },
          { text: 'はとても' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'だった。' },
        ],
        translation: [
          { text: 'That scene was very ' },
          { text: gloss, isTarget: true },
          { text: '.' },
        ],
      },
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `とても${vocab.w}な説明を聞いた。`,
        segments: [
          { text: 'とても' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'な' },
          { text: '説明', reading: 'せつめい' },
          { text: 'を' },
          { text: '聞', reading: 'き' },
          { text: 'いた。' },
        ],
        translation: [
          { text: 'I heard a very ' },
          { text: gloss, isTarget: true },
          { text: ' explanation.' },
        ],
      },
    ];
  }

  if (pos.startsWith('v')) {
    const verbPhrase = gloss.toLowerCase().startsWith('to ') ? gloss.slice(3) : gloss;
    return [
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `毎日の生活の中で${vocab.w}ことがある。`,
        segments: [
          { text: '毎日', reading: 'まいにち' },
          { text: 'の' },
          { text: '生活', reading: 'せいかつ' },
          { text: 'の' },
          { text: '中', reading: 'なか' },
          { text: 'で' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'ことがある。' },
        ],
        translation: [
          { text: 'In daily life, there are times to ' },
          { text: verbPhrase, isTarget: true },
          { text: '.' },
        ],
      },
      {
        targetWord: vocab.w,
        targetReading: vocab.r,
        gloss,
        sentence: `明日は時間を見つけて${vocab.w}つもりだ。`,
        segments: [
          { text: '明日', reading: 'あした' },
          { text: 'は' },
          { text: '時間', reading: 'じかん' },
          { text: 'を' },
          { text: '見', reading: 'み' },
          { text: 'つけて' },
          { text: vocab.w, reading: vocab.r, isTarget: true },
          { text: 'つもりだ。' },
        ],
        translation: [
          { text: 'Tomorrow I plan to find time to ' },
          { text: verbPhrase, isTarget: true },
          { text: '.' },
        ],
      },
    ];
  }

  return [
    {
      targetWord: vocab.w,
      targetReading: vocab.r,
      gloss,
      sentence: `今日の勉強で${vocab.w}という言葉を覚えた。`,
      segments: [
        { text: '今日', reading: 'きょう' },
        { text: 'の' },
        { text: '勉強', reading: 'べんきょう' },
        { text: 'で' },
        { text: vocab.w, reading: vocab.r, isTarget: true },
        { text: 'という' },
        { text: '言葉', reading: 'ことば' },
        { text: 'を' },
        { text: '覚', reading: 'おぼ' },
        { text: 'えた。' },
      ],
      translation: [
        { text: "In today's study, I learned the word for " },
        { text: gloss, isTarget: true },
        { text: '.' },
      ],
    },
    {
      targetWord: vocab.w,
      targetReading: vocab.r,
      gloss,
      sentence: `ノートに${vocab.w}の意味を書きました。`,
      segments: [
        { text: 'ノートに' },
        { text: vocab.w, reading: vocab.r, isTarget: true },
        { text: 'の' },
        { text: '意味', reading: 'いみ' },
        { text: 'を' },
        { text: '書', reading: 'か' },
        { text: 'きました。' },
      ],
      translation: [
        { text: 'I wrote the meaning of ' },
        { text: gloss, isTarget: true },
        { text: ' in my notebook.' },
      ],
    },
  ];
}

function buildTatoebaSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = TATOEBA_POOL[vocab.w];
  if (!entries || entries.length === 0) return [];

  const gloss = cleanGlossForSentence(vocab.g);
  return entries.map(([surface, trans, eng]) => {
    const { plain, segments } = parseTatoebaTranscription(trans, surface, vocab.r);
    return {
      targetWord: surface,
      targetReading: vocab.r,
      gloss,
      sentence: plain,
      segments,
      translation: highlightTargetInEnglish(eng, vocab.g),
      attribution: 'Tatoeba',
    };
  });
}

function buildNadeshikoSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = NADESHIKO_POOL[`${vocab.w}・${vocab.r}`];
  if (!entries || entries.length === 0) return [];

  const gloss = cleanGlossForSentence(vocab.g);
  return entries.map(([surface, trans, eng]) => {
    const { plain, segments } = parseTatoebaTranscription(trans, surface, vocab.r);
    return {
      targetWord: surface,
      targetReading: vocab.r,
      gloss,
      sentence: plain,
      segments,
      translation: highlightTargetInEnglish(eng, vocab.g),
      attribution: 'Nadeshiko',
    };
  });
}

function buildImmersionKitSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = IMMERSIONKIT_POOL[`${vocab.w}・${vocab.r}`];
  if (!entries || entries.length === 0) return [];

  const gloss = cleanGlossForSentence(vocab.g);
  return entries.map(([surface, trans, eng]) => {
    const { plain, segments } = parseTatoebaTranscription(trans, surface, vocab.r);
    return {
      targetWord: surface,
      targetReading: vocab.r,
      gloss,
      sentence: plain,
      segments,
      translation: highlightTargetInEnglish(eng, vocab.g),
      attribution: 'ImmersionKit',
    };
  });
}

interface CardBuilderAccumulator {
  id: string;
  displayTerm: string;
  displayReading: string;
  isIrregular: boolean;
  wkLevel: number | string;
  vocabs: WKBunproVocabEntry[];
}

function buildCatalog(): Map<number | string, FlashcardData[]> {
  const byLevel = new Map<number | string, FlashcardData[]>();
  for (let lvl = 1; lvl <= 60; lvl++) {
    byLevel.set(lvl, []);
  }
  ['n5', 'n4', 'n3', 'n2', 'n1'].forEach((n) => byLevel.set(n, []));

  const wkCardIds = new Set<string>();
  const wkAccById = new Map<string, CardBuilderAccumulator>();

  for (const vocab of WK_BUNPRO_VOCAB) {
    const decomposed = decomposeWord(vocab.w, vocab.r);
    if (decomposed) {
      const seenKanjiInWord = new Set<string>();
      for (const part of decomposed) {
        const kanjiEntry = WK_KANJI[part.kanji];
        if (!kanjiEntry) continue;

        const id = `${part.kanji}・${part.reading}`;
        if (seenKanjiInWord.has(id)) continue;
        seenKanjiInWord.add(id);
        wkCardIds.add(id);

        let acc = wkAccById.get(id);
        if (!acc) {
          acc = {
            id,
            displayTerm: part.kanji,
            displayReading: part.reading,
            isIrregular: false,
            wkLevel: vocab.wk,
            vocabs: [vocab],
          };
          wkAccById.set(id, acc);
        } else {
          if (typeof acc.wkLevel === 'number' && vocab.wk < acc.wkLevel) {
            acc.wkLevel = vocab.wk;
          }
          if (!acc.vocabs.some((v) => v.w === vocab.w)) {
            acc.vocabs.push(vocab);
          }
        }
      }
    } else {
      const readingHira = katakanaToHiragana(vocab.r);
      const id = `${vocab.w}・${readingHira}`;
      wkCardIds.add(id);
      if (!wkAccById.has(id)) {
        wkAccById.set(id, {
          id,
          displayTerm: vocab.w,
          displayReading: readingHira,
          isIrregular: true,
          wkLevel: vocab.wk,
          vocabs: [vocab],
        });
      } else {
        const acc = wkAccById.get(id);
        if (acc && typeof acc.wkLevel === 'number' && vocab.wk < acc.wkLevel) {
          acc.wkLevel = vocab.wk;
        }
        if (acc && !acc.vocabs.some((v) => v.w === vocab.w)) {
          acc.vocabs.push(vocab);
        }
      }
    }
  }

  const buildSentencesForAcc = (acc: CardBuilderAccumulator): CardSentence[] => {
    const sentences: CardSentence[] = [];
    const seenSentenceText = new Set<string>();

    const addSentence = (s: CardSentence) => {
      if (seenSentenceText.has(s.sentence)) return false;
      seenSentenceText.add(s.sentence);
      const normalizedSegments = s.segments.map((seg) =>
        seg.units && seg.units.length > 0
          ? seg
          : { ...seg, units: buildUnitsForToken(seg.text, seg.reading) }
      );
      sentences.push({
        ...s,
        segments: normalizedSegments,
        attribution: s.attribution ?? 'AI Generated',
      });
      return true;
    };

    // 1. Collect non-AI sentences first (1 per vocab for variety, up to 6)
    if (acc.vocabs.length >= 2) {
      for (const v of acc.vocabs) {
        if (sentences.length >= 6) break;
        const tatoeba = buildTatoebaSentencesForVocab(v);
        if (tatoeba.length > 0) {
          addSentence(tatoeba[0]);
        } else {
          const nadeshiko = buildNadeshikoSentencesForVocab(v);
          if (nadeshiko.length > 0) {
            addSentence(nadeshiko[0]);
          } else {
            const ik = buildImmersionKitSentencesForVocab(v);
            if (ik.length > 0) {
              addSentence(ik[0]);
            }
          }
        }
      }
    }

    // 2. If fewer than 2 non-AI sentences, add additional non-AI sentences across vocabs
    if (sentences.length < 2) {
      for (const v of acc.vocabs) {
        for (const t of buildTatoebaSentencesForVocab(v)) {
          addSentence(t);
          if (sentences.length >= 4) break;
        }
        if (sentences.length >= 2) break;
      }
    }

    if (sentences.length < 2) {
      for (const v of acc.vocabs) {
        for (const n of buildNadeshikoSentencesForVocab(v)) {
          addSentence(n);
          if (sentences.length >= 4) break;
        }
        if (sentences.length >= 2) break;
      }
    }

    if (sentences.length < 2) {
      for (const v of acc.vocabs) {
        for (const ik of buildImmersionKitSentencesForVocab(v)) {
          addSentence(ik);
          if (sentences.length >= 4) break;
        }
        if (sentences.length >= 2) break;
      }
    }

    // 3. Only if ZERO non-AI sentences exist for this item, fall back to curated / AI generated
    if (sentences.length === 0) {
      if (acc.vocabs.length >= 2) {
        for (const v of acc.vocabs) {
          if (sentences.length >= 6) break;
          const curated = CURATED_BY_WORD.get(v.w);
          if (curated) {
            addSentence({
              targetWord: curated.targetWord,
              targetReading: curated.targetReading,
              gloss: cleanGlossForSentence(v.g),
              sentence: curated.sentence,
              segments: curated.segments,
              translation: curated.translation,
            });
          } else {
            addSentence(buildFallbackSentences(v)[0]);
          }
        }
      }

      if (sentences.length < 2) {
        const curatedList = CURATED_BY_ID.get(acc.id) ?? [];
        for (const c of curatedList) {
          addSentence({
            targetWord: c.targetWord,
            targetReading: c.targetReading,
            gloss: cleanGlossForSentence(acc.vocabs[0]?.g ?? ''),
            sentence: c.sentence,
            segments: c.segments,
            translation: c.translation,
          });
        }
      }

      if (sentences.length < 2 && acc.vocabs[0]) {
        for (const fb of buildFallbackSentences(acc.vocabs[0])) {
          addSentence(fb);
          if (sentences.length >= 2) break;
        }
      }
    }

    return sentences;
  };

  for (const acc of wkAccById.values()) {
    const sentences = buildSentencesForAcc(acc);
    const card: FlashcardData = {
      id: acc.id,
      displayTerm: acc.displayTerm,
      displayReading: acc.displayReading,
      isIrregular: acc.isIrregular,
      wkLevel: acc.wkLevel,
      sentences,
    };
    const list = byLevel.get(card.wkLevel);
    if (list) list.push(card);
  }

  // Bunpro N5-N1 categories for vocabulary not covered in WaniKani levels 1-60
  const allVocabs = [...WK_BUNPRO_VOCAB, ...BUNPRO_EXTRA_VOCAB];
  const bpAccById = new Map<string, { displayTerm: string; displayReading: string; isIrregular: boolean; maxBv: number; vocabs: WKBunproVocabEntry[] }>();

  for (const vocab of allVocabs) {
    if (!vocab.bv) continue;
    const decomposed = decomposeWord(vocab.w, vocab.r);
    if (decomposed) {
      const seenKanjiInWord = new Set<string>();
      for (const part of decomposed) {
        const id = `${part.kanji}・${part.reading}`;
        if (wkCardIds.has(id)) continue;
        if (seenKanjiInWord.has(id)) continue;
        seenKanjiInWord.add(id);

        let item = bpAccById.get(id);
        if (!item) {
          item = {
            displayTerm: part.kanji,
            displayReading: part.reading,
            isIrregular: false,
            maxBv: vocab.bv,
            vocabs: [vocab],
          };
          bpAccById.set(id, item);
        } else {
          if (vocab.bv > item.maxBv) item.maxBv = vocab.bv;
          if (!item.vocabs.some((v) => v.w === vocab.w)) item.vocabs.push(vocab);
        }
      }
    } else {
      const readingHira = katakanaToHiragana(vocab.r);
      const id = `${vocab.w}・${readingHira}`;
      if (wkCardIds.has(id)) continue;
      let item = bpAccById.get(id);
      if (!item) {
        bpAccById.set(id, {
          displayTerm: vocab.w,
          displayReading: readingHira,
          isIrregular: true,
          maxBv: vocab.bv,
          vocabs: [vocab],
        });
      } else {
        if (vocab.bv > item.maxBv) item.maxBv = vocab.bv;
        if (!item.vocabs.some((v) => v.w === vocab.w)) item.vocabs.push(vocab);
      }
    }
  }

  const BV_TO_KEY: Record<number, string> = {
    5: 'n5',
    4: 'n4',
    3: 'n3',
    2: 'n2',
    1: 'n1',
  };

  for (const [id, item] of bpAccById.entries()) {
    const levelKey = BV_TO_KEY[item.maxBv] ?? 'n1';
    const acc: CardBuilderAccumulator = {
      id,
      displayTerm: item.displayTerm,
      displayReading: item.displayReading,
      isIrregular: item.isIrregular,
      wkLevel: levelKey,
      vocabs: item.vocabs,
    };
    const sentences = buildSentencesForAcc(acc);
    const card: FlashcardData = {
      id: acc.id,
      displayTerm: acc.displayTerm,
      displayReading: acc.displayReading,
      isIrregular: acc.isIrregular,
      wkLevel: levelKey,
      sentences,
    };
    const list = byLevel.get(levelKey);
    if (list) list.push(card);
  }

  for (const [lvl, list] of byLevel.entries()) {
    list.sort((a, b) => {
      if (a.isIrregular !== b.isIrregular) return Number(a.isIrregular) - Number(b.isIrregular);
      return (
        a.displayTerm.localeCompare(b.displayTerm, 'ja') ||
        a.displayReading.localeCompare(b.displayReading, 'ja')
      );
    });
    byLevel.set(lvl, list);
  }

  return byLevel;
}

const CATALOG_BY_LEVEL = buildCatalog();
const CATALOG_BY_ID = new Map<string, FlashcardData>();
for (const list of CATALOG_BY_LEVEL.values()) {
  for (const card of list) {
    CATALOG_BY_ID.set(card.id, card);
  }
}

export const ALL_LEVELS: (number | string)[] = [
  'n5',
  'n4',
  'n3',
  'n2',
  'n1',
  ...Array.from({ length: 60 }, (_, i) => i + 1),
];

export function getLevelLabel(level: number | string): string {
  if (typeof level === 'string' && level.startsWith('n')) {
    return `Bunpro N${level.slice(1).toUpperCase()}`;
  }
  return `WK ${level}`;
}

export function getFlashcardById(id: string): FlashcardData | undefined {
  return CATALOG_BY_ID.get(id);
}

export function getFlashcardsByLevel(level: number | string): FlashcardData[] {
  return CATALOG_BY_LEVEL.get(level) ?? [];
}

export function getLevelCardCount(level: number | string): number {
  return (CATALOG_BY_LEVEL.get(level) ?? []).length;
}

export function pickRandomSentence(
  card: FlashcardData,
  previousSentence?: string
): CardSentence {
  const pool = card.sentences;
  if (pool.length === 0) {
    return {
      targetWord: card.displayTerm,
      targetReading: card.displayReading,
      gloss: '',
      sentence: card.displayTerm,
      segments: [{ text: card.displayTerm, reading: card.displayReading, isTarget: true }],
      translation: [{ text: card.displayReading }],
      attribution: 'AI Generated',
    };
  }
  if (pool.length === 1) return pool[0];

  const candidates = previousSentence
    ? pool.filter((s) => s.sentence !== previousSentence)
    : pool;
  const source = candidates.length > 0 ? candidates : pool;
  return source[Math.floor(Math.random() * source.length)];
}

/**
 * Builds a curated 10-card test review queue exercising:
 * - Multi-kanji words where both kanji are in the queue (人口: 人・じん + 口・こう, 統一: 統・とう + 一・いつ, 入り口: 入・い + 口・くち, 大学: 大・だい + 学・がく)
 * - Multi-kanji words where the other kanji is NOT in the queue (工学/考古学/学年/人生)
 * - Sample sentences containing other kanji readings present in the review stack (男・おとこ, 見・み, 口・くち, 学・がく)
 */
const TEST_PROPERTY_CARD_IDS = [
  '口・こう',
  '入・い',
  '口・くち',
  '男・おとこ',
  '見・み',
  '人・じん',
  '統・とう',
  '一・いつ',
  '学・がく',
  '大・だい',
];

export function createRandomReviewTestPool(count = 10): {
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
} {
  const catalogById = new Map<string, FlashcardData>();
  for (const list of CATALOG_BY_LEVEL.values()) {
    for (const card of list) {
      catalogById.set(card.id, card);
    }
  }

  const picked: FlashcardData[] = [];
  const pickedIds = new Set<string>();

  for (const id of TEST_PROPERTY_CARD_IDS) {
    if (picked.length >= count) break;
    const card = catalogById.get(id);
    if (card && !pickedIds.has(card.id)) {
      picked.push(card);
      pickedIds.add(card.id);
    }
  }

  if (picked.length < count) {
    const extras = Array.from(catalogById.values()).filter((c) => !pickedIds.has(c.id));
    for (let i = extras.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [extras[i], extras[j]] = [extras[j], extras[i]];
    }
    for (const card of extras) {
      if (picked.length >= count) break;
      picked.push(card);
      pickedIds.add(card.id);
    }
  }

  const now = Date.now();
  const cardsById: Record<string, FlashcardData> = {};
  const srsById: Record<string, SRSCardState> = {};

  picked.forEach((card, idx) => {
    const stage =
      TEST_REVIEWABLE_STAGES[Math.floor(Math.random() * TEST_REVIEWABLE_STAGES.length)];
    cardsById[card.id] = card;
    srsById[card.id] = createSeededReviewState(card.id, stage, now, (count - idx) * 60_000);
  });

  return { cardsById, srsById };
}
