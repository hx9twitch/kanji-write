import wkKanjiRaw from '../data/wkKanji.json';
import joyoKanjiRaw from '../data/joyoKanji.json';
import wkBunproVocabRaw from '../data/wkBunproVocab.json';
import bunproExtraVocabRaw from '../data/bunproExtraVocab.json';
import yojiVocabRaw from '../data/yojiVocab.json';
import joyoVocabRaw from '../data/joyoVocab.json';
import tatoebaPoolRaw from '../data/tatoebaPool.json';
import yojiTatoebaPoolRaw from '../data/yojiTatoebaPool.json';
import nadeshikoPoolRaw from '../data/nadeshikoPool.json';
import immersionKitPoolRaw from '../data/immersionKitPool.json';
import wiktionaryPoolRaw from '../data/wiktionaryPool.json';
import tedPoolRaw from '../data/tedPool.json';
import kfttPoolRaw from '../data/kfttPool.json';
import wikiPlacePoolRaw from '../data/wikiPlacePool.json';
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
import { HOUR_MS, TEST_REVIEWABLE_STAGES, createSeededReviewState, shuffleArray } from './srs';

interface RawYojiEntry {
  id: number;
  w: string;
  r: string;
  pos: string;
  g: string;
}

export const WK_KANJI: Record<string, WKKanjiEntry> = wkKanjiRaw as Record<string, WKKanjiEntry>;
function isWkKanji(ch: string): boolean {
  const entry = WK_KANJI[ch];
  return Boolean(entry && entry.wk > 0);
}
export const WK_BUNPRO_VOCAB: WKBunproVocabEntry[] = wkBunproVocabRaw as WKBunproVocabEntry[];
export const BUNPRO_EXTRA_VOCAB: WKBunproVocabEntry[] = bunproExtraVocabRaw as WKBunproVocabEntry[];
export const YOJI_VOCAB: WKBunproVocabEntry[] = (yojiVocabRaw as RawYojiEntry[]).map((y) => ({
  id: y.id,
  w: y.w,
  r: y.r,
  wk: 'yoji',
  bv: 0,
  pos: y.pos,
  g: y.g,
}));
export const JOYO_VOCAB: WKBunproVocabEntry[] = (joyoVocabRaw as RawYojiEntry[]).map((y) => ({
  id: y.id,
  w: y.w,
  r: y.r,
  wk: 'joyo',
  bv: 0,
  pos: y.pos,
  g: y.g,
}));

// Each entry in tatoebaPoolRaw is [surfaceForm, transcriptionMarkup, englishTranslation]
type RawTatoebaTuple = [string, string, string];
const TATOEBA_POOL: Record<string, RawTatoebaTuple[]> =
  tatoebaPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const YOJI_TATOEBA_POOL: Record<string, RawTatoebaTuple[]> =
  yojiTatoebaPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const NADESHIKO_POOL: Record<string, RawTatoebaTuple[]> =
  nadeshikoPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const IMMERSIONKIT_POOL: Record<string, RawTatoebaTuple[]> =
  immersionKitPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const WIKTIONARY_POOL: Record<string, RawTatoebaTuple[]> =
  wiktionaryPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const TED_POOL: Record<string, RawTatoebaTuple[]> =
  tedPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const KFTT_POOL: Record<string, RawTatoebaTuple[]> =
  kfttPoolRaw as unknown as Record<string, RawTatoebaTuple[]>;
const WIKI_PLACE_POOL: Record<string, RawTatoebaTuple[]> =
  wikiPlacePoolRaw as unknown as Record<string, RawTatoebaTuple[]>;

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

const HANDAKUTEN_MAP: Record<string, string> = {
  は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ',
};

const REV_VOICED_FIRST: Record<string, string[]> = {};
for (const [u, v] of Object.entries(RENDAKU_MAP)) {
  (REV_VOICED_FIRST[v] ||= []).push(u);
}
for (const [u, v] of Object.entries(HANDAKUTEN_MAP)) {
  (REV_VOICED_FIRST[v] ||= []).push(u);
}

// Non-hyphen kun entries in KANJIDIC2 that are strictly rendaku suffix variants of an existing unvoiced reading
const PURE_RENDAKU_NON_HYPHEN = new Set(['所:どころ', '頃:ごろ', '殻:がら']);

const ICHIDAN_STEM_ENDINGS = new Set([
  'え', 'け', 'せ', 'て', 'ね', 'へ', 'め', 'れ',
  'げ', 'ぜ', 'で', 'べ', 'ぺ',
  'い', 'き', 'し', 'ち', 'に', 'ひ', 'み', 'り',
  'ぎ', 'じ', 'ぢ', 'び', 'ぴ',
]);

function getCompoundForms(raw: string): { match: string; base: string }[] {
  const hira = katakanaToHiragana(raw);
  const noHyphen = hira.replace(/-/g, '');
  const dotIdx = noHyphen.indexOf('.');
  if (dotIdx < 0) return noHyphen ? [{ match: noHyphen, base: noHyphen }] : [];
  const stem = noHyphen.slice(0, dotIdx);
  const okuri = noHyphen.slice(dotIdx + 1);
  if (!stem) return [];

  const out: { match: string; base: string }[] = [{ match: stem, base: stem }];
  if (okuri.length === 1 && !['う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む', 'る'].includes(okuri)) {
    out.push({ match: stem + okuri, base: stem });
  }
  if (okuri === 'く') out.push({ match: stem + 'き', base: stem });
  if (okuri === 'ぐ') out.push({ match: stem + 'ぎ', base: stem });
  if (okuri === 'す') out.push({ match: stem + 'し', base: stem });
  if (okuri === 'つ') out.push({ match: stem + 'ち', base: stem });
  if (okuri === 'む') out.push({ match: stem + 'み', base: stem });
  if (okuri === 'ぶ') out.push({ match: stem + 'び', base: stem });
  if (okuri === 'う') out.push({ match: stem + 'い', base: stem });
  if (okuri === 'る') out.push({ match: stem + 'り', base: stem });
  if (okuri.length === 2 && okuri.endsWith('る') && ICHIDAN_STEM_ENDINGS.has(okuri[0])) {
    out.push({ match: stem + okuri[0], base: stem });
  }
  return out;
}

interface ReadingCandidate {
  match: string;
  base: string;
  isExact: boolean;
  isRendaku: boolean;
}

const KANJI_CANDIDATES_CACHE = new Map<string, ReadingCandidate[]>();
const FOLDED_LEGACY_CARD_ID_MAP = new Map<string, string>();

function buildKanjiCandidates(ch: string): ReadingCandidate[] {
  const kEntry = WK_KANJI[ch];
  if (!kEntry) return [];

  const nonHyphenKunForms = kEntry.kun
    .filter((raw) => !raw.startsWith('-') && !PURE_RENDAKU_NON_HYPHEN.has(`${ch}:${katakanaToHiragana(raw)}`))
    .flatMap(getCompoundForms);

  const unvoicedSet = new Set<string>(nonHyphenKunForms.map((f) => f.match));
  const unvoicedBaseByMatch = new Map<string, string>();
  for (const f of nonHyphenKunForms) {
    const existing = unvoicedBaseByMatch.get(f.match);
    if (!existing || (f.match === f.base && existing !== f.match)) {
      unvoicedBaseByMatch.set(f.match, f.base);
    }
  }
  for (const raw of kEntry.kun) {
    if (raw.startsWith('-')) {
      for (const f of getCompoundForms(raw)) {
        if (f.match && !REV_VOICED_FIRST[f.match[0]]) {
          unvoicedSet.add(f.match);
          const existing = unvoicedBaseByMatch.get(f.match);
          if (!existing || (f.match === f.base && existing !== f.match)) {
            unvoicedBaseByMatch.set(f.match, f.base);
          }
        }
      }
    }
  }

  const exactBases: { match: string; base: string }[] = [];
  for (const raw of kEntry.on) {
    const s = cleanReadingStem(raw);
    if (s) exactBases.push({ match: s, base: s });
  }
  for (const raw of kEntry.kun) {
    const hira = katakanaToHiragana(raw);
    const stem = cleanReadingStem(raw);
    if (!stem) continue;

    if (PURE_RENDAKU_NON_HYPHEN.has(`${ch}:${hira}`)) {
      const uvs = REV_VOICED_FIRST[stem[0]] ?? [];
      const baseMatch = uvs.map((u) => unvoicedBaseByMatch.get(u + stem.slice(1))).find(Boolean);
      if (baseMatch) {
        FOLDED_LEGACY_CARD_ID_MAP.set(`${ch}・${stem}`, `${ch}・${baseMatch}`);
      }
      continue;
    }

    const forms = getCompoundForms(raw);
    if (raw.startsWith('-')) {
      const uvs = REV_VOICED_FIRST[stem[0]] ?? [];
      let foldedBase: string | undefined;
      for (const u of uvs) {
        const direct = unvoicedBaseByMatch.get(u + stem.slice(1));
        if (direct) {
          foldedBase = direct;
          break;
        }
        for (const f of forms) {
          const matched = unvoicedBaseByMatch.get(u + f.match.slice(1));
          if (matched) {
            foldedBase = matched;
            break;
          }
        }
        if (foldedBase) break;
      }
      if (foldedBase) {
        FOLDED_LEGACY_CARD_ID_MAP.set(`${ch}・${stem}`, `${ch}・${foldedBase}`);
        continue;
      }
    }

    for (const f of forms) {
      if (!f.match) continue;
      // Fold sokuon counter stems like みっ.つ / よっ.つ / むっ.つ / やっ.つ back to み / よ / む / や
      // when the base reading already exists in unvoicedSet.
      if (
        hira.endsWith('.つ') &&
        f.match.endsWith('っ') &&
        f.match.length >= 2 &&
        unvoicedSet.has(f.match.slice(0, -1))
      ) {
        const root = f.match.slice(0, -1);
        const rootBase = unvoicedBaseByMatch.get(root) ?? root;
        FOLDED_LEGACY_CARD_ID_MAP.set(`${ch}・${f.match}`, `${ch}・${rootBase}`);
        exactBases.push({ match: f.match, base: rootBase });
      } else {
        exactBases.push(f);
      }
    }
  }

  const exactMatchSet = new Set(exactBases.map((x) => x.match));
  const candidates: ReadingCandidate[] = [];

  for (const eb of exactBases) {
    candidates.push({ match: eb.match, base: eb.base, isExact: true, isRendaku: false });

    const voicedStarts: string[] = [];
    const first = eb.match[0];
    if (RENDAKU_MAP[first]) voicedStarts.push(RENDAKU_MAP[first] + eb.match.slice(1));
    if (first === 'ち') voicedStarts.push('じ' + eb.match.slice(1));
    if (first === 'つ') voicedStarts.push('ず' + eb.match.slice(1));
    if (HANDAKUTEN_MAP[first]) voicedStarts.push(HANDAKUTEN_MAP[first] + eb.match.slice(1));

    const endsSokuonTarget = /[ちつくき]$/.test(eb.match);

    for (const v of voicedStarts) {
      if (!exactMatchSet.has(v)) {
        candidates.push({ match: v, base: eb.base, isExact: false, isRendaku: true });
      }
      if (endsSokuonTarget) {
        const sokuVoiced = v.length === 1 ? `${v}っ` : `${v.slice(0, -1)}っ`;
        if (!exactMatchSet.has(sokuVoiced)) {
          candidates.push({ match: sokuVoiced, base: eb.base, isExact: false, isRendaku: true });
        }
      }
    }

    if (endsSokuonTarget) {
      const soku = eb.match.length === 1 ? `${eb.match}っ` : `${eb.match.slice(0, -1)}っ`;
      if (!exactMatchSet.has(soku)) {
        candidates.push({ match: soku, base: eb.base, isExact: false, isRendaku: false });
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.match.length !== a.match.length) return b.match.length - a.match.length;
    if (b.isExact !== a.isExact) return Number(b.isExact) - Number(a.isExact);
    const aDirect = a.match === a.base;
    const bDirect = b.match === b.base;
    if (bDirect !== aDirect) return Number(bDirect) - Number(aDirect);
    if (b.base.length !== a.base.length) return b.base.length - a.base.length;
    return Number(a.isRendaku) - Number(b.isRendaku);
  });

  return candidates;
}

function getKanjiCandidates(ch: string): ReadingCandidate[] {
  let cached = KANJI_CANDIDATES_CACHE.get(ch);
  if (!cached) {
    cached = buildKanjiCandidates(ch);
    KANJI_CANDIDATES_CACHE.set(ch, cached);
  }
  return cached;
}

interface DecomposedKanji {
  kanji: string;
  reading: string;
  isExact: boolean;
  isRendaku: boolean;
}

function decomposeWord(word: string, rawReading: string): DecomposedKanji[] | null {
  const chars = Array.from(word);
  const reading = katakanaToHiragana(rawReading);

  function dp(ci: number, ri: number): DecomposedKanji[] | null {
    if (ci === chars.length && ri === reading.length) return [];
    if (ci === chars.length || ri > reading.length) return null;

    const ch = chars[ci];
    if (ch === '々' && ci > 0) {
      const prevKanji = chars[ci - 1];
      if (!WK_KANJI[prevKanji]) return null;
      for (const cand of getKanjiCandidates(prevKanji)) {
        if (reading.startsWith(cand.match, ri)) {
          const sub = dp(ci + 1, ri + cand.match.length);
          if (sub) {
            return [
              {
                kanji: prevKanji,
                reading: cand.base,
                isExact: cand.isExact,
                isRendaku: cand.isRendaku,
              },
              ...sub,
            ];
          }
        }
      }
      return null;
    }

    const kEntry = WK_KANJI[ch];
    if (!kEntry) {
      const chHira = katakanaToHiragana(ch);
      if (reading.startsWith(chHira, ri)) {
        return dp(ci + 1, ri + chHira.length);
      }
      return null;
    }

    for (const cand of getKanjiCandidates(ch)) {
      if (reading.startsWith(cand.match, ri)) {
        const sub = dp(ci + 1, ri + cand.match.length);
        if (sub) {
          return [
            {
              kanji: ch,
              reading: cand.base,
              isExact: cand.isExact,
              isRendaku: cand.isRendaku,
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

const KANJI_CHAR_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf々]/;

function decomposeWithKana(word: string, rawReading: string): SentenceUnit[] | null {
  const chars = Array.from(word);
  const reading = katakanaToHiragana(rawReading);

  function dp(ci: number, ri: number): SentenceUnit[] | null {
    if (ci === chars.length && ri === reading.length) return [];
    if (ci === chars.length || ri > reading.length) return null;

    const ch = chars[ci];
    if (ch === '々' && ci > 0) {
      const prevKanji = chars[ci - 1];
      if (!WK_KANJI[prevKanji]) return null;
      for (const cand of getKanjiCandidates(prevKanji)) {
        if (reading.startsWith(cand.match, ri)) {
          const sub = dp(ci + 1, ri + cand.match.length);
          if (sub) {
            return [
              {
                text: '々',
                reading: cand.match,
                cardId: `${prevKanji}・${cand.base}`,
                isKanji: true,
              },
              ...sub,
            ];
          }
        }
      }
      return null;
    }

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

    for (const cand of getKanjiCandidates(ch)) {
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
  const isDigitOnly = (s: string) => /^[0-9０-９]+$/.test(s);
  for (const u of units) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !prev.isKanji &&
      !u.isKanji &&
      isDigitOnly(prev.text) === isDigitOnly(u.text)
    ) {
      prev.text += u.text;
      prev.reading += u.reading;
    } else {
      merged.push({ ...u });
    }
  }
  return merged;
}

export const DIGIT_TO_KANJI_NUMERAL: Record<string, string> = {
  '0': '零',
  '０': '零',
  '1': '一',
  '１': '一',
  '2': '二',
  '２': '二',
  '3': '三',
  '３': '三',
  '4': '四',
  '４': '四',
  '5': '五',
  '５': '五',
  '6': '六',
  '６': '六',
  '7': '七',
  '７': '七',
  '8': '八',
  '８': '八',
  '9': '九',
  '９': '九',
  '10': '十',
  '１０': '十',
};

export function buildUnitsForToken(
  text: string,
  reading?: string,
  perCharReadings?: string[]
): SentenceUnit[] {
  if (!reading) {
    return [{ text, reading: katakanaToHiragana(text), isKanji: false }];
  }

  const hiraReading = katakanaToHiragana(reading);

  if (!KANJI_CHAR_REGEX.test(text)) {
    const digitKanaMatch = /^([0-9０-９]+)([\u3041-\u3096\u30a1-\u30fc]+)$/.exec(text);
    if (digitKanaMatch) {
      const kanaRest = katakanaToHiragana(digitKanaMatch[2]);
      if (hiraReading.endsWith(kanaRest) && hiraReading.length > kanaRest.length) {
        return [
          {
            text: digitKanaMatch[1],
            reading: hiraReading.slice(0, -kanaRest.length),
            isKanji: false,
          },
          {
            text: digitKanaMatch[2],
            reading: kanaRest,
            isKanji: false,
          },
        ];
      }
    }
    return [{ text, reading: hiraReading, isKanji: false }];
  }

  const digitKanjiMatch = /^([0-9０-９]+)(.+)$/.exec(text);
  if (digitKanjiMatch && KANJI_CHAR_REGEX.test(digitKanjiMatch[2])) {
    const digitPart = digitKanjiMatch[1];
    const restPart = digitKanjiMatch[2];
    for (let splitIdx = 1; splitIdx < hiraReading.length; splitIdx++) {
      const subUnits = decomposeWithKana(restPart, hiraReading.slice(splitIdx));
      if (subUnits) {
        return mergeAdjacentKanaUnits([
          { text: digitPart, reading: hiraReading.slice(0, splitIdx), isKanji: false },
          ...subUnits,
        ]);
      }
    }
  }

  const chars = Array.from(text);

  if (
    perCharReadings &&
    perCharReadings.length === chars.length &&
    chars.every((ch, idx) => Boolean(WK_KANJI[ch]) || (ch === '々' && idx > 0 && Boolean(WK_KANJI[chars[idx - 1]])))
  ) {
    const units: SentenceUnit[] = chars.map((ch, idx) => {
      const subReading = katakanaToHiragana(perCharReadings[idx]);
      const targetKanji = ch === '々' && idx > 0 ? chars[idx - 1] : ch;
      const single = decomposeWithKana(targetKanji, subReading);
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
        cardId: `${targetKanji}・${subReading}`,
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
  const rawUnits =
    segment.units && segment.units.length > 0
      ? segment.units
      : buildUnitsForToken(segment.text, segment.reading);
  if (FOLDED_LEGACY_CARD_ID_MAP.size === 0) return rawUnits;
  return rawUnits.map((u) => {
    if (!u.cardId) return u;
    const mapped = FOLDED_LEGACY_CARD_ID_MAP.get(u.cardId);
    return mapped ? { ...u, cardId: mapped } : u;
  });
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
    const rawCombined = targetReadingParts.join('');
    const hasCorruptDigits = /[0-9０-９]/.test(rawCombined);
    const combinedReading =
      rawCombined && !hasCorruptDigits ? rawCombined : fallbackReading;
    const units =
      !hasCorruptDigits && targetUnits.length > 0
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
  const entries = TATOEBA_POOL[vocab.w] ?? YOJI_TATOEBA_POOL[vocab.w];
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

function buildWiktionarySentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = WIKTIONARY_POOL[vocab.w];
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
      attribution: 'Wiktionary',
    };
  });
}

function buildTedSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = TED_POOL[vocab.w];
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
      attribution: 'TED2020',
    };
  });
}

function buildKfttSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = KFTT_POOL[vocab.w];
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
      attribution: 'KFTT',
    };
  });
}

function buildWikiPlaceSentencesForVocab(vocab: WKBunproVocabEntry): CardSentence[] {
  const entries = WIKI_PLACE_POOL[vocab.w];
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
      attribution: 'Wikipedia',
    };
  });
}

interface CardBuilderAccumulator {
  id: string;
  displayTerm: string;
  displayReading: string;
  isIrregular: boolean;
  isMergedPair?: boolean;
  wkLevel: number | string;
  vocabs: WKBunproVocabEntry[];
  rendakuVocabKeys?: Set<string>;
}

export interface MergedPairCardRecord {
  id: string;
  displayTerm: string;
  displayReading: string;
  wkLevel: number | string;
  replacedCardIds: string[];
  words: { w: string; r: string; g: string }[];
}

export interface ExceptionRecordRaw {
  acc: CardBuilderAccumulator;
  status: 'removed' | 'kept_only_kanji';
  soleKanjiReasons: string[];
}

export interface RareReadingRecordRaw {
  acc: CardBuilderAccumulator;
  status: 'removed' | 'kept_only_kanji';
  soleKanjiReasons: string[];
}

function vocabKey(vocab: WKBunproVocabEntry): string {
  return `${vocab.w}・${vocab.r}`;
}

export function isWaniKaniLevel(level: number | string): boolean {
  return typeof level === 'number' || (typeof level === 'string' && level.startsWith('extra_'));
}

export function isBunproLevel(level: number | string): boolean {
  return typeof level === 'string' && /^n[1-5]$/.test(level);
}

export function isJoyoLevel(level: number | string): boolean {
  return level === 'joyo';
}

const DECOMPOSED_LEGACY_CARD_ID_MAP = new Map<string, string>();

function getCatalogLevelSortRank(level: number | string): number {
  if (typeof level === 'number') return level;
  if (typeof level === 'string' && level.startsWith('extra_')) {
    const n = Number(level.slice(6));
    return 100 + (Number.isFinite(n) ? n : 99);
  }
  const bpOrder: Record<string, number> = { n5: 201, n4: 202, n3: 203, n2: 204, n1: 205 };
  if (typeof level === 'string' && bpOrder[level]) return bpOrder[level];
  if (level === 'joyo') return 250;
  return 300;
}

function buildCatalog(): {
  byLevel: Map<number | string, FlashcardData[]>;
  buildSentencesForAcc: (acc: CardBuilderAccumulator) => CardSentence[];
  exceptionRecords: ExceptionRecordRaw[];
  rareReadingRecords: RareReadingRecordRaw[];
  mergedPairRecords: MergedPairCardRecord[];
} {
  const byLevel = new Map<number | string, FlashcardData[]>();
  for (let lvl = 1; lvl <= 60; lvl++) {
    byLevel.set(lvl, []);
    if (lvl % 10 === 0) {
      byLevel.set(`extra_${lvl}`, []);
    }
  }
  ['n5', 'n4', 'n3', 'n2', 'n1', 'joyo', 'other'].forEach((n) => byLevel.set(n, []));

  const wkCardIds = new Set<string>();
  const wkAccById = new Map<string, CardBuilderAccumulator>();

  const coreWkVocabs = WK_BUNPRO_VOCAB.filter(
    (v) => v.wk !== 'other' && (v.id >= 1_000_000 || (v.id >= 990_000 && v.id < 991_000))
  );
  const extraCommonVocabs = WK_BUNPRO_VOCAB.filter(
    (v) => v.wk === 'other' || (v.id >= 991_000 && v.id < 999_999)
  );

  // Genuine WK multi-reading irregular words where the same kanji word also has a separate regular reading in WK
  const GENUINE_SECONDARY_IRREGULAR_IDS = new Set([
    '一日・ついたち',
    '身体・からだ',
    '流行・はやり',
    '経緯・いきさつ',
    '疾風・はやて',
    '他所・よそ',
  ]);

  const decomposedCoreWords = new Set<string>();
  const pendingIrregularCoreVocabs: WKBunproVocabEntry[] = [];

  // Pass 1A: Core WaniKani curriculum vocab — regular kanji reading decompositions first
  for (const vocab of coreWkVocabs) {
    const decomposed = decomposeWord(vocab.w, vocab.r);
    if (decomposed) {
      decomposedCoreWords.add(vocab.w);
      const legacyIrregId = `${vocab.w}・${katakanaToHiragana(vocab.r)}`;
      if (decomposed[0]) {
        const firstCardId = `${decomposed[0].kanji}・${decomposed[0].reading}`;
        if (legacyIrregId !== firstCardId && !DECOMPOSED_LEGACY_CARD_ID_MAP.has(legacyIrregId)) {
          DECOMPOSED_LEGACY_CARD_ID_MAP.set(legacyIrregId, firstCardId);
        }
      }

      const rendakuByCard = new Map<string, boolean>();
      for (const part of decomposed) {
        if (!isWkKanji(part.kanji)) continue;
        const id = `${part.kanji}・${part.reading}`;
        rendakuByCard.set(id, (rendakuByCard.get(id) ?? false) || part.isRendaku);
      }

      const seenKanjiInWord = new Set<string>();
      for (const part of decomposed) {
        if (!isWkKanji(part.kanji)) continue;

        const id = `${part.kanji}・${part.reading}`;
        if (seenKanjiInWord.has(id)) continue;
        seenKanjiInWord.add(id);
        wkCardIds.add(id);

        const isRendakuUsage = rendakuByCard.get(id) === true;
        const vKey = vocabKey(vocab);

        let acc = wkAccById.get(id);
        if (!acc) {
          acc = {
            id,
            displayTerm: part.kanji,
            displayReading: part.reading,
            isIrregular: false,
            wkLevel: vocab.wk,
            vocabs: [vocab],
            rendakuVocabKeys: isRendakuUsage ? new Set([vKey]) : new Set(),
          };
          wkAccById.set(id, acc);
        } else {
          if (typeof acc.wkLevel === 'number' && typeof vocab.wk === 'number' && vocab.wk < acc.wkLevel) {
            acc.wkLevel = vocab.wk;
          }
          if (!acc.vocabs.some((v) => v.w === vocab.w)) {
            acc.vocabs.push(vocab);
          }
          if (isRendakuUsage) {
            (acc.rendakuVocabKeys ??= new Set()).add(vKey);
          }
        }
      }
    } else {
      pendingIrregularCoreVocabs.push(vocab);
    }
  }

  // Pass 1B: True irregular WK vocabulary (skip secondary JMdict variants of already-decomposed words like 申し申し・もしもし)
  for (const vocab of pendingIrregularCoreVocabs) {
    const readingHira = katakanaToHiragana(vocab.r);
    const id = `${vocab.w}・${readingHira}`;
    if (decomposedCoreWords.has(vocab.w) && !GENUINE_SECONDARY_IRREGULAR_IDS.has(id)) {
      continue;
    }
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
      if (acc && typeof acc.wkLevel === 'number' && typeof vocab.wk === 'number' && vocab.wk < acc.wkLevel) {
        acc.wkLevel = vocab.wk;
      }
      if (acc && !acc.vocabs.some((v) => v.w === vocab.w)) {
        acc.vocabs.push(vocab);
      }
    }
  }

  // Compute the last WK level where WaniKani teaches a new reading for each kanji
  const kanjiLastReadingWk = new Map<string, number>();
  for (const acc of wkAccById.values()) {
    if (!acc.isIrregular && typeof acc.wkLevel === 'number') {
      const prev = kanjiLastReadingWk.get(acc.displayTerm);
      if (prev === undefined || acc.wkLevel > prev) {
        kanjiLastReadingWk.set(acc.displayTerm, acc.wkLevel);
      }
    }
  }

  const getExtraBucketForKanji = (kanji: string): string => {
    const lastWk = kanjiLastReadingWk.get(kanji) ?? (WK_KANJI[kanji]?.wk || 60);
    const bucket = Math.min(60, Math.max(10, Math.ceil(lastWk / 10) * 10));
    return `extra_${bucket}`;
  };

  const getExtraBucketForWord = (word: string): string => {
    const kanjis = Array.from(word).filter((ch) => KANJI_CHAR_REGEX.test(ch));
    if (kanjis.some((ch) => !isWkKanji(ch))) return 'other';
    if (kanjis.length === 0) return 'extra_10';
    const maxLastWk = Math.max(
      ...kanjis.map((ch) => kanjiLastReadingWk.get(ch) ?? (WK_KANJI[ch]?.wk || 60))
    );
    const bucket = Math.min(60, Math.max(10, Math.ceil(maxLastWk / 10) * 10));
    return `extra_${bucket}`;
  };

  // Pass 2: Extra common words discovered outside core WK/Bunpro (bv === 0 only; JLPT/Bunpro bv > 0 goes to Pass 3)
  for (const vocab of extraCommonVocabs) {
    if (vocab.bv > 0) continue;
    const chars = Array.from(vocab.w);
    const hasNonWkKanji = chars.some(
      (ch) => KANJI_CHAR_REGEX.test(ch) && !isWkKanji(ch)
    );

    if (hasNonWkKanji) {
      const readingHira = katakanaToHiragana(vocab.r);
      const id = `${vocab.w}・${readingHira}`;
      const extraLevel =
        typeof vocab.wk === 'string' && vocab.wk.startsWith('extra_') ? vocab.wk : 'other';
      wkCardIds.add(id);
      const existing = wkAccById.get(id);
      if (!existing) {
        wkAccById.set(id, {
          id,
          displayTerm: vocab.w,
          displayReading: readingHira,
          isIrregular: true,
          wkLevel: extraLevel,
          vocabs: [vocab],
        });
      } else if (!existing.vocabs.some((v) => v.w === vocab.w)) {
        existing.vocabs.push(vocab);
      }
      continue;
    }

    const decomposed = decomposeWord(vocab.w, vocab.r);
    if (decomposed) {
      const legacyIrregId = `${vocab.w}・${katakanaToHiragana(vocab.r)}`;
      if (decomposed[0]) {
        const firstCardId = `${decomposed[0].kanji}・${decomposed[0].reading}`;
        if (legacyIrregId !== firstCardId && !DECOMPOSED_LEGACY_CARD_ID_MAP.has(legacyIrregId)) {
          DECOMPOSED_LEGACY_CARD_ID_MAP.set(legacyIrregId, firstCardId);
        }
      }

      const rendakuByCard = new Map<string, boolean>();
      for (const part of decomposed) {
        if (!isWkKanji(part.kanji)) continue;
        const id = `${part.kanji}・${part.reading}`;
        rendakuByCard.set(id, (rendakuByCard.get(id) ?? false) || part.isRendaku);
      }

      const seenKanjiInWord = new Set<string>();
      for (const part of decomposed) {
        if (!isWkKanji(part.kanji)) continue;

        const id = `${part.kanji}・${part.reading}`;
        if (seenKanjiInWord.has(id)) continue;
        seenKanjiInWord.add(id);
        wkCardIds.add(id);

        const isRendakuUsage = rendakuByCard.get(id) === true;
        const vKey = vocabKey(vocab);

        const acc = wkAccById.get(id);
        if (acc) {
          if (!acc.vocabs.some((v) => v.w === vocab.w)) {
            acc.vocabs.push(vocab);
          }
          if (isRendakuUsage) {
            (acc.rendakuVocabKeys ??= new Set()).add(vKey);
          }
        } else {
          wkAccById.set(id, {
            id,
            displayTerm: part.kanji,
            displayReading: part.reading,
            isIrregular: false,
            wkLevel: getExtraBucketForKanji(part.kanji),
            vocabs: [vocab],
            rendakuVocabKeys: isRendakuUsage ? new Set([vKey]) : new Set(),
          });
        }
      }
    } else {
      const readingHira = katakanaToHiragana(vocab.r);
      const id = `${vocab.w}・${readingHira}`;
      wkCardIds.add(id);
      const acc = wkAccById.get(id);
      if (acc) {
        if (!acc.vocabs.some((v) => v.w === vocab.w)) {
          acc.vocabs.push(vocab);
        }
      } else {
        wkAccById.set(id, {
          id,
          displayTerm: vocab.w,
          displayReading: readingHira,
          isIrregular: true,
          wkLevel: getExtraBucketForWord(vocab.w),
          vocabs: [vocab],
        });
      }
    }
  }

  const buildSentencesForAcc = (acc: CardBuilderAccumulator): CardSentence[] => {
    const sentences: CardSentence[] = [];
    const seenSentenceText = new Set<string>();
    const rendakuKeys = acc.rendakuVocabKeys ?? new Set<string>();
    let totalNonRendakuSelected = 0;
    let totalRendakuSelected = 0;

    const addSentence = (s: CardSentence, isRendakuSentence = false) => {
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
        sourceReading: s.sourceReading ?? acc.displayReading,
        sourceCardId: s.sourceCardId ?? acc.id,
      });
      if (isRendakuSentence) totalRendakuSelected++;
      else totalNonRendakuSelected++;
      return true;
    };

    const collectRoundRobin = (
      queues: CardSentence[][],
      limit: number,
      isRendakuBucket: boolean
    ): number => {
      let added = 0;
      let round = 0;
      while (added < limit) {
        let progressed = false;
        for (const list of queues) {
          if (round < list.length) {
            if (addSentence(list[round], isRendakuBucket)) {
              added++;
              if (added >= limit) break;
            }
            progressed = true;
          }
        }
        if (!progressed) break;
        round++;
      }
      return added;
    };

    const collectUpToForSource = (
      getter: (v: WKBunproVocabEntry) => CardSentence[],
      cap: number
    ) => {
      const nonRendakuVocabs: WKBunproVocabEntry[] = [];
      const rendakuVocabs: WKBunproVocabEntry[] = [];
      for (const v of acc.vocabs) {
        if (rendakuKeys.has(vocabKey(v))) rendakuVocabs.push(v);
        else nonRendakuVocabs.push(v);
      }

      if (nonRendakuVocabs.length === 0 || rendakuVocabs.length === 0) {
        const isRendakuOnly = nonRendakuVocabs.length === 0 && rendakuVocabs.length > 0;
        collectRoundRobin(acc.vocabs.map((v) => getter(v)), cap, isRendakuOnly);
        return;
      }

      const nonRendakuQueues = nonRendakuVocabs.map((v) => getter(v));
      const rendakuQueues = rendakuVocabs.map((v) => getter(v));

      const hasNonRendaku = nonRendakuQueues.some((q) => q.length > 0);
      const hasRendaku = rendakuQueues.some((q) => q.length > 0);

      if (!hasNonRendaku || !hasRendaku) {
        if (hasNonRendaku) collectRoundRobin(nonRendakuQueues, cap, false);
        else if (hasRendaku) collectRoundRobin(rendakuQueues, cap, true);
        return;
      }

      // Target ~25-40% rendaku examples across the card: always include >= 1 rendaku sentence
      // per source when available, and cap rendaku at 1-2 out of 5 so non-rendaku stays dominant.
      const totalSoFar = totalNonRendakuSelected + totalRendakuSelected;
      const rendakuTarget =
        totalSoFar > 0 && totalRendakuSelected / totalSoFar >= 0.32
          ? 1
          : Math.max(1, Math.min(2, Math.floor(cap * 0.4)));
      const nonRendakuTarget = Math.max(1, cap - rendakuTarget);

      let added = 0;
      added += collectRoundRobin(nonRendakuQueues, nonRendakuTarget, false);
      if (added < cap) {
        added += collectRoundRobin(rendakuQueues, Math.min(rendakuTarget, cap - added), true);
      }
      // Backfill any unused slots up to cap from non-rendaku first, then rendaku
      if (added < cap) {
        added += collectRoundRobin(nonRendakuQueues, cap - added, false);
      }
      if (added < cap) {
        collectRoundRobin(rendakuQueues, cap - added, true);
      }
    };

    // 1. Collect up to 5 non-AI sentences per source with balanced rendaku representation
    collectUpToForSource(buildTatoebaSentencesForVocab, 5);
    collectUpToForSource(buildNadeshikoSentencesForVocab, 5);
    collectUpToForSource(buildImmersionKitSentencesForVocab, 5);
    collectUpToForSource(buildWiktionarySentencesForVocab, 5);
    collectUpToForSource(buildTedSentencesForVocab, 5);
    collectUpToForSource(buildKfttSentencesForVocab, 5);
    collectUpToForSource(buildWikiPlaceSentencesForVocab, 5);

    // 2. If fewer than 2 sentences exist for this item, fall back to AI generated
    if (sentences.length < 2) {
      if (acc.vocabs.length >= 2) {
        const nonR = acc.vocabs.filter((v) => !rendakuKeys.has(vocabKey(v)));
        const rend = acc.vocabs.filter((v) => rendakuKeys.has(vocabKey(v)));
        const orderedFallbackVocabs: { v: WKBunproVocabEntry; isR: boolean }[] = [];
        if (nonR.length > 0 && rend.length > 0) {
          for (const v of nonR.slice(0, 4)) orderedFallbackVocabs.push({ v, isR: false });
          for (const v of rend.slice(0, 2)) orderedFallbackVocabs.push({ v, isR: true });
          for (const v of nonR.slice(4)) orderedFallbackVocabs.push({ v, isR: false });
          for (const v of rend.slice(2)) orderedFallbackVocabs.push({ v, isR: true });
        } else {
          for (const v of acc.vocabs) orderedFallbackVocabs.push({ v, isR: rendakuKeys.has(vocabKey(v)) });
        }

        for (const { v, isR } of orderedFallbackVocabs) {
          if (sentences.length >= 6) break;
          addSentence(buildFallbackSentences(v)[0], isR);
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

  // Bunpro N5-N1 categories for vocabulary not covered in WaniKani levels 1-60
  const allVocabs = [...WK_BUNPRO_VOCAB, ...BUNPRO_EXTRA_VOCAB];
  const extraWkAccById = new Map<string, CardBuilderAccumulator>();
  const bpAccById = new Map<
    string,
    {
      displayTerm: string;
      displayReading: string;
      isIrregular: boolean;
      maxBv: number;
      vocabs: WKBunproVocabEntry[];
      rendakuVocabKeys: Set<string>;
    }
  >();

  for (const vocab of allVocabs) {
    if (!vocab.bv) continue;
    const decomposed = decomposeWord(vocab.w, vocab.r);
    if (decomposed) {
      const legacyIrregId = `${vocab.w}・${katakanaToHiragana(vocab.r)}`;
      if (decomposed[0]) {
        const firstCardId = `${decomposed[0].kanji}・${decomposed[0].reading}`;
        if (legacyIrregId !== firstCardId && !DECOMPOSED_LEGACY_CARD_ID_MAP.has(legacyIrregId)) {
          DECOMPOSED_LEGACY_CARD_ID_MAP.set(legacyIrregId, firstCardId);
        }
      }

      const rendakuByCard = new Map<string, boolean>();
      for (const part of decomposed) {
        const id = `${part.kanji}・${part.reading}`;
        rendakuByCard.set(id, (rendakuByCard.get(id) ?? false) || part.isRendaku);
      }

      const seenKanjiInWord = new Set<string>();
      for (const part of decomposed) {
        const id = `${part.kanji}・${part.reading}`;
        if (wkCardIds.has(id)) continue;
        if (seenKanjiInWord.has(id)) continue;
        seenKanjiInWord.add(id);

        const isRendakuUsage = rendakuByCard.get(id) === true;
        const vKey = vocabKey(vocab);

        // If this reading belongs to a WaniKani kanji and was not introduced in WK 1-60,
        // place it in that kanji's WK Extra section rather than Bunpro.
        if (isWkKanji(part.kanji)) {
          const wordMaxKanjiWk = Math.max(
            kanjiLastReadingWk.get(part.kanji) ?? (WK_KANJI[part.kanji]?.wk || 60),
            ...Array.from(vocab.w)
              .filter((ch) => isWkKanji(ch))
              .map((ch) => WK_KANJI[ch]?.wk || 0)
          );
          const candidateBucket = `extra_${Math.min(60, Math.max(10, Math.ceil(wordMaxKanjiWk / 10) * 10))}`;
          let extraAcc = extraWkAccById.get(id);
          if (!extraAcc) {
            extraAcc = {
              id,
              displayTerm: part.kanji,
              displayReading: part.reading,
              isIrregular: false,
              wkLevel: candidateBucket,
              vocabs: [vocab],
              rendakuVocabKeys: isRendakuUsage ? new Set([vKey]) : new Set(),
            };
            extraWkAccById.set(id, extraAcc);
          } else {
            if (!extraAcc.vocabs.some((v) => v.w === vocab.w)) {
              extraAcc.vocabs.push(vocab);
            }
            if (isRendakuUsage) {
              (extraAcc.rendakuVocabKeys ??= new Set()).add(vKey);
            }
          }
          continue;
        }

        let item = bpAccById.get(id);
        if (!item) {
          item = {
            displayTerm: part.kanji,
            displayReading: part.reading,
            isIrregular: false,
            maxBv: vocab.bv,
            vocabs: [vocab],
            rendakuVocabKeys: isRendakuUsage ? new Set([vKey]) : new Set(),
          };
          bpAccById.set(id, item);
        } else {
          if (vocab.bv > item.maxBv) item.maxBv = vocab.bv;
          if (!item.vocabs.some((v) => v.w === vocab.w)) item.vocabs.push(vocab);
          if (isRendakuUsage) item.rendakuVocabKeys.add(vKey);
        }
      }
    } else {
      const readingHira = katakanaToHiragana(vocab.r);
      const id = `${vocab.w}・${readingHira}`;
      if (wkCardIds.has(id)) continue;
      const item = bpAccById.get(id);
      if (!item) {
        bpAccById.set(id, {
          displayTerm: vocab.w,
          displayReading: readingHira,
          isIrregular: true,
          maxBv: vocab.bv,
          vocabs: [vocab],
          rendakuVocabKeys: new Set(),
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

  // Consolidate all accumulators before pair merging, filtering, and sentence building
  const allAccs: CardBuilderAccumulator[] = Array.from(wkAccById.values());
  for (const extraAcc of extraWkAccById.values()) {
    allAccs.push(extraAcc);
  }
  for (const [id, item] of bpAccById.entries()) {
    const levelKey = BV_TO_KEY[item.maxBv] ?? 'n1';
    allAccs.push({
      id,
      displayTerm: item.displayTerm,
      displayReading: item.displayReading,
      isIrregular: item.isIrregular,
      wkLevel: levelKey,
      vocabs: item.vocabs,
      rendakuVocabKeys: item.rendakuVocabKeys,
    });
  }

  // Step #4: Merge exclusive kanji pairs into single cards (do NOT merge one-sided dependencies)
  const nonIdiomVocabsBySurface = new Map<string, WKBunproVocabEntry>();
  const nonIdiomWordsByKanji = new Map<string, Set<string>>();
  for (const vocab of allVocabs) {
    if (!nonIdiomVocabsBySurface.has(vocab.w)) {
      nonIdiomVocabsBySurface.set(vocab.w, vocab);
    }
    for (const ch of Array.from(vocab.w)) {
      if (!KANJI_CHAR_REGEX.test(ch)) continue;
      let set = nonIdiomWordsByKanji.get(ch);
      if (!set) {
        set = new Set<string>();
        nonIdiomWordsByKanji.set(ch, set);
      }
      set.add(vocab.w);
    }
  }

  const exclusivePairGroups: { kanjis: string[]; words: WKBunproVocabEntry[] }[] = [];
  const seenExclusivePairSurface = new Set<string>();
  const pairKanjisByMultiSignature = new Map<string, string[]>();

  for (const [kanji, wordSet] of nonIdiomWordsByKanji.entries()) {
    if (wordSet.size > 1) {
      const signature = Array.from(wordSet).sort().join('\0');
      let list = pairKanjisByMultiSignature.get(signature);
      if (!list) {
        list = [];
        pairKanjisByMultiSignature.set(signature, list);
      }
      list.push(kanji);
      continue;
    }

    if (wordSet.size !== 1) continue;
    const surface = Array.from(wordSet)[0];
    const vocab = nonIdiomVocabsBySurface.get(surface);
    if (!vocab) continue;
    const wordKanjis = Array.from(vocab.w).filter((ch) => KANJI_CHAR_REGEX.test(ch));
    const uniqueWordKanjis = Array.from(new Set(wordKanjis));
    if (uniqueWordKanjis.length < 2) continue;

    const allExclusive = uniqueWordKanjis.every(
      (ch) => (nonIdiomWordsByKanji.get(ch)?.size ?? 0) === 1
    );
    if (allExclusive && !seenExclusivePairSurface.has(surface)) {
      seenExclusivePairSurface.add(surface);
      exclusivePairGroups.push({ kanjis: uniqueWordKanjis, words: [vocab] });
    }
  }

  for (const [signature, groupKanjis] of pairKanjisByMultiSignature.entries()) {
    if (groupKanjis.length < 2) continue;
    const groupWords = signature
      .split('\0')
      .map((s) => nonIdiomVocabsBySurface.get(s))
      .filter((v): v is WKBunproVocabEntry => Boolean(v))
      .sort((a, b) => a.w.length - b.w.length || a.w.localeCompare(b.w, 'ja'));
    if (groupWords.length === 0) continue;

    const primaryWord = groupWords[0];
    const groupKanjiSet = new Set(groupKanjis);
    const orderedKanjis: string[] = [];
    for (const ch of Array.from(primaryWord.w)) {
      if (groupKanjiSet.has(ch) && !orderedKanjis.includes(ch)) {
        orderedKanjis.push(ch);
      }
    }
    for (const ch of groupKanjis) {
      if (!orderedKanjis.includes(ch)) orderedKanjis.push(ch);
    }
    exclusivePairGroups.push({ kanjis: orderedKanjis, words: groupWords });
  }

  const mergedPairRecords: MergedPairCardRecord[] = [];
  const replacedAccIds = new Set<string>();
  const addedPairAccs: CardBuilderAccumulator[] = [];

  for (const group of exclusivePairGroups) {
    const groupSet = new Set(group.kanjis);
    const memberAccs = allAccs.filter(
      (acc) => !acc.isIrregular && groupSet.has(acc.displayTerm)
    );
    const coveredMembers = new Set(memberAccs.map((a) => a.displayTerm));
    if (coveredMembers.size < 2) continue;

    const primaryWord = group.words[0];
    const pairTerm = group.kanjis.join('');
    let pairReading = '';
    if (primaryWord && primaryWord.w === pairTerm) {
      pairReading = katakanaToHiragana(primaryWord.r);
    } else {
      pairReading = group.kanjis
        .map((k) => memberAccs.find((a) => a.displayTerm === k)?.displayReading ?? '')
        .join('');
    }
    if (!pairReading && primaryWord) {
      pairReading = katakanaToHiragana(primaryWord.r);
    }

    const mergedId = `${pairTerm}・${pairReading}`;
    const sortedLevels = memberAccs
      .map((a) => a.wkLevel)
      .sort((a, b) => getCatalogLevelSortRank(a) - getCatalogLevelSortRank(b));
    const mergedLevel = sortedLevels[0] ?? 'other';

    const mergedVocabs: WKBunproVocabEntry[] = [];
    const seenW = new Set<string>();
    for (const a of memberAccs) {
      for (const v of a.vocabs) {
        if (!seenW.has(v.w)) {
          seenW.add(v.w);
          mergedVocabs.push(v);
        }
      }
    }
    for (const v of group.words) {
      if (!seenW.has(v.w)) {
        seenW.add(v.w);
        mergedVocabs.push(v);
      }
    }

    const mergedRendakuKeys = new Set<string>();
    for (const a of memberAccs) {
      for (const k of a.rendakuVocabKeys ?? []) {
        mergedRendakuKeys.add(k);
      }
    }

    const replacedIds = memberAccs.map((a) => a.id);
    for (const oldId of replacedIds) {
      replacedAccIds.add(oldId);
      FOLDED_LEGACY_CARD_ID_MAP.set(oldId, mergedId);
    }

    addedPairAccs.push({
      id: mergedId,
      displayTerm: pairTerm,
      displayReading: pairReading,
      isIrregular: false,
      isMergedPair: true,
      wkLevel: mergedLevel,
      vocabs: mergedVocabs,
      rendakuVocabKeys: mergedRendakuKeys,
    });

    mergedPairRecords.push({
      id: mergedId,
      displayTerm: pairTerm,
      displayReading: pairReading,
      wkLevel: mergedLevel,
      replacedCardIds: replacedIds,
      words: mergedVocabs.map((v) => ({
        w: v.w,
        r: katakanaToHiragana(v.r),
        g: v.g,
      })),
    });
  }

  const postMergeAccs = [
    ...allAccs.filter((a) => !replacedAccIds.has(a.id)),
    ...addedPairAccs,
  ];

  // Step #5 & #6: Remove Exceptions (isIrregular) and Rare Extra/Bunpro Readings (< 3 vocab words),
  // while keeping at least one card for every kanji so all kanji stay represented.
  const isRareBonusAcc = (acc: CardBuilderAccumulator): boolean =>
    !acc.isIrregular &&
    !acc.isMergedPair &&
    typeof acc.wkLevel === 'string' &&
    acc.vocabs.length < 3;

  const extractKanjiChars = (term: string): string[] =>
    Array.from(term).filter((ch) => KANJI_CHAR_REGEX.test(ch));

  const allKanjiInDeck = new Set<string>();
  for (const acc of postMergeAccs) {
    for (const k of extractKanjiChars(acc.displayTerm)) {
      allKanjiInDeck.add(k);
    }
  }

  const keptAccIds = new Set<string>();
  const coveredKanji = new Set<string>();

  for (const acc of postMergeAccs) {
    if (!acc.isIrregular && !isRareBonusAcc(acc)) {
      keptAccIds.add(acc.id);
      for (const k of extractKanjiChars(acc.displayTerm)) {
        coveredKanji.add(k);
      }
    }
  }

  // Fallback Pass A (#6): if a kanji ONLY has rare Extra/Bunpro readings (< 3 words), keep its primary/best one
  const rareKeptReasons = new Map<string, Set<string>>();
  for (const kanji of allKanjiInDeck) {
    if (coveredKanji.has(kanji)) continue;
    const candidates = postMergeAccs
      .filter((acc) => isRareBonusAcc(acc) && acc.displayTerm === kanji)
      .sort(
        (a, b) =>
          b.vocabs.length - a.vocabs.length ||
          getCatalogLevelSortRank(a.wkLevel) - getCatalogLevelSortRank(b.wkLevel) ||
          a.displayReading.length - b.displayReading.length ||
          a.id.localeCompare(b.id, 'ja')
      );
    if (candidates.length > 0) {
      const chosen = candidates[0];
      keptAccIds.add(chosen.id);
      coveredKanji.add(kanji);
      let reasons = rareKeptReasons.get(chosen.id);
      if (!reasons) {
        reasons = new Set<string>();
        rareKeptReasons.set(chosen.id, reasons);
      }
      reasons.add(kanji);
    }
  }

  // Fallback Pass B (#5): if a kanji ONLY exists in exception (irregular) cards, keep a covering exception card
  const exceptionKeptReasons = new Map<string, Set<string>>();
  for (const kanji of allKanjiInDeck) {
    if (coveredKanji.has(kanji)) continue;
    const candidates = postMergeAccs
      .filter((acc) => acc.isIrregular && extractKanjiChars(acc.displayTerm).includes(kanji))
      .sort(
        (a, b) =>
          a.displayTerm.length - b.displayTerm.length ||
          b.vocabs.length - a.vocabs.length ||
          getCatalogLevelSortRank(a.wkLevel) - getCatalogLevelSortRank(b.wkLevel) ||
          a.id.localeCompare(b.id, 'ja')
      );
    if (candidates.length > 0) {
      const chosen = candidates[0];
      keptAccIds.add(chosen.id);
      for (const k of extractKanjiChars(chosen.displayTerm)) {
        coveredKanji.add(k);
      }
      let reasons = exceptionKeptReasons.get(chosen.id);
      if (!reasons) {
        reasons = new Set<string>();
        exceptionKeptReasons.set(chosen.id, reasons);
      }
      reasons.add(kanji);
    }
  }

  const exceptionRecords: ExceptionRecordRaw[] = [];
  const rareReadingRecords: RareReadingRecordRaw[] = [];

  for (const acc of postMergeAccs) {
    const isKept = keptAccIds.has(acc.id);
    if (acc.isIrregular) {
      exceptionRecords.push({
        acc,
        status: isKept ? 'kept_only_kanji' : 'removed',
        soleKanjiReasons: Array.from(exceptionKeptReasons.get(acc.id) ?? []),
      });
    } else if (isRareBonusAcc(acc)) {
      rareReadingRecords.push({
        acc,
        status: isKept ? 'kept_only_kanji' : 'removed',
        soleKanjiReasons: Array.from(rareKeptReasons.get(acc.id) ?? []),
      });
    }

    if (!isKept) continue;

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

  for (const vocab of JOYO_VOCAB) {
    const readingHira = katakanaToHiragana(vocab.r);
    const id = `${vocab.w}・${readingHira}`;
    const acc: CardBuilderAccumulator = {
      id,
      displayTerm: vocab.w,
      displayReading: readingHira,
      isIrregular: false,
      wkLevel: 'joyo',
      vocabs: [vocab],
    };
    const sentences = buildSentencesForAcc(acc);
    const card: FlashcardData = {
      id: acc.id,
      displayTerm: acc.displayTerm,
      displayReading: acc.displayReading,
      isIrregular: false,
      wkLevel: 'joyo',
      sentences,
    };
    byLevel.get('joyo')?.push(card);
  }

  for (const [, list] of byLevel.entries()) {
    list.sort((a, b) => {
      if (a.isIrregular !== b.isIrregular) return Number(a.isIrregular) - Number(b.isIrregular);
      return (
        a.displayTerm.localeCompare(b.displayTerm, 'ja') ||
        a.displayReading.localeCompare(b.displayReading, 'ja')
      );
    });
  }

  return {
    byLevel,
    buildSentencesForAcc,
    exceptionRecords,
    rareReadingRecords,
    mergedPairRecords,
  };
}

const {
  byLevel: CATALOG_BY_LEVEL,
  buildSentencesForAcc,
  exceptionRecords: RAW_EXCEPTION_RECORDS,
  rareReadingRecords: RAW_RARE_READING_RECORDS,
  mergedPairRecords: MERGED_PAIR_RECORDS,
} = buildCatalog();
const CATALOG_BY_ID = new Map<string, FlashcardData>();
const CATALOG_BY_CANONICAL_TERM = new Map<string, FlashcardData[]>();
for (const list of CATALOG_BY_LEVEL.values()) {
  for (const card of list) {
    CATALOG_BY_ID.set(card.id, card);
    if (!card.isIrregular && Array.from(card.displayTerm).length === 1) {
      let termList = CATALOG_BY_CANONICAL_TERM.get(card.displayTerm);
      if (!termList) {
        termList = [];
        CATALOG_BY_CANONICAL_TERM.set(card.displayTerm, termList);
      }
      termList.push(card);
    }
  }
}

const YOJI_CARDS: FlashcardData[] = YOJI_VOCAB.map((vocab) => {
  const readingHira = katakanaToHiragana(vocab.r);
  const id = `yoji:${vocab.w}・${readingHira}`;
  const sentences = buildSentencesForAcc({
    id,
    displayTerm: vocab.w,
    displayReading: readingHira,
    isIrregular: true,
    wkLevel: 'yoji',
    vocabs: [vocab],
  });
  return {
    id,
    displayTerm: vocab.w,
    displayReading: readingHira,
    isIrregular: true,
    wkLevel: 'yoji',
    sentences,
  };
});

const YOJI_BY_ID = new Map<string, FlashcardData>();
for (const card of YOJI_CARDS) {
  YOJI_BY_ID.set(card.id, card);
}

const WK_ORDERED_LEVELS: (number | string)[] = [];
for (let lvl = 1; lvl <= 60; lvl++) {
  WK_ORDERED_LEVELS.push(lvl);
  if (lvl % 10 === 0) {
    WK_ORDERED_LEVELS.push(`extra_${lvl}`);
  }
}

export const ALL_LEVELS: (number | string)[] = [
  ...WK_ORDERED_LEVELS,
  'n5',
  'n4',
  'n3',
  'n2',
  'n1',
  'joyo',
  'other',
];

export function getLevelLabel(level: number | string): string {
  if (level === 'yoji') return '四字熟語';
  if (level === 'joyo') return 'Jōyō';
  if (level === 'other') return 'Other Common Words';
  if (typeof level === 'string' && level.startsWith('extra_')) {
    return `WK Extra ${level.slice(6)}`;
  }
  if (typeof level === 'string' && level.startsWith('n')) {
    return `Bunpro N${level.slice(1).toUpperCase()}`;
  }
  return `WK ${level}`;
}

export function getFlashcardById(id: string): FlashcardData | undefined {
  const direct = CATALOG_BY_ID.get(id) ?? YOJI_BY_ID.get(id);
  if (direct) return direct;
  const aliasId =
    FOLDED_LEGACY_CARD_ID_MAP.get(id) ?? DECOMPOSED_LEGACY_CARD_ID_MAP.get(id);
  return aliasId ? CATALOG_BY_ID.get(aliasId) : undefined;
}

/**
 * Returns the canonical SRS card ID for a card or raw ID:
 * - Single-kanji regular reading cards ("日・にち", "日・じつ") collapse to the kanji ("日")
 * - Merged pairs ("岐阜・ぎふ") and kept exceptions ("檸檬・れもん") keep their full ID
 */
export function getCanonicalSrsId(cardOrId: FlashcardData | string): string {
  if (typeof cardOrId !== 'string') {
    if (!cardOrId.isIrregular && Array.from(cardOrId.displayTerm).length === 1) {
      return cardOrId.displayTerm;
    }
    return cardOrId.id;
  }

  const direct = getFlashcardById(cardOrId);
  if (direct) {
    return getCanonicalSrsId(direct);
  }

  if (CATALOG_BY_CANONICAL_TERM.has(cardOrId)) {
    return cardOrId;
  }

  const prefix = cardOrId.split('・')[0];
  if (
    prefix &&
    prefix !== cardOrId &&
    Array.from(prefix).length === 1 &&
    CATALOG_BY_CANONICAL_TERM.has(prefix)
  ) {
    return prefix;
  }

  return cardOrId;
}

/**
 * Resolves a FlashcardData view for a canonical SRS card ID, filtering/combining sentences
 * across unlocked readings and respecting focusedReading / pausedReadings.
 */
export function resolveReviewCard(
  canonicalOrRawId: string,
  srs?: SRSCardState,
  extraCardsById: Record<string, FlashcardData> = {}
): FlashcardData | undefined {
  const direct =
    CATALOG_BY_ID.get(canonicalOrRawId) ??
    YOJI_BY_ID.get(canonicalOrRawId) ??
    extraCardsById[canonicalOrRawId];
  if (direct) return direct;

  const readingCards = CATALOG_BY_CANONICAL_TERM.get(canonicalOrRawId);
  if (!readingCards || readingCards.length === 0) {
    return getFlashcardById(canonicalOrRawId);
  }

  const unlocked = srs?.unlockedReadings;
  let activeCards = readingCards;

  if (unlocked && unlocked.length > 0) {
    const unlockedCards = readingCards.filter((c) => unlocked.includes(c.displayReading));
    if (unlockedCards.length > 0) {
      if (srs?.focusedReading && unlocked.includes(srs.focusedReading)) {
        const focusedCards = unlockedCards.filter(
          (c) => c.displayReading === srs.focusedReading
        );
        if (focusedCards.length > 0) {
          activeCards = focusedCards;
        } else {
          activeCards = unlockedCards;
        }
      } else {
        const pausedSet = new Set(srs?.pausedReadings ?? []);
        const unpaused = unlockedCards.filter((c) => !pausedSet.has(c.displayReading));
        activeCards = unpaused.length > 0 ? unpaused : unlockedCards;
      }
    }
  }

  const mergedSentences: CardSentence[] = [];
  const seenSentenceText = new Set<string>();
  for (const c of activeCards) {
    for (const s of c.sentences) {
      if (seenSentenceText.has(s.sentence)) continue;
      seenSentenceText.add(s.sentence);
      mergedSentences.push(s);
    }
  }

  const earliestLevel = activeCards
    .map((c) => c.wkLevel)
    .sort((a, b) => getCatalogLevelSortRank(a) - getCatalogLevelSortRank(b))[0];

  return {
    id: canonicalOrRawId,
    displayTerm: canonicalOrRawId,
    displayReading: activeCards[0]?.displayReading ?? '',
    isIrregular: false,
    wkLevel: earliestLevel ?? readingCards[0].wkLevel,
    sentences: mergedSentences,
  };
}

/**
 * Normalizes / migrates saved SRS entries so single-kanji readings share one canonical
 * kanji card ID. If an imported/saved map contains multiple separate reading cards for the
 * same kanji, they are merged and reset to Beginner 1 as requested.
 */
export function migrateSrsMapToCanonical(
  rawSrsById: Record<string, SRSCardState>,
  extraCardsById: Record<string, FlashcardData> = {},
  now = Date.now()
): {
  srsById: Record<string, SRSCardState>;
  cardsById: Record<string, FlashcardData>;
} {
  type GroupItem = {
    rawId: string;
    entry: SRSCardState;
    readingCard?: FlashcardData;
  };

  const groups = new Map<string, GroupItem[]>();

  for (const [rawId, entry] of Object.entries(rawSrsById)) {
    if (!entry) continue;
    const id = entry.id || rawId;
    const readingCard = getFlashcardById(id) ?? extraCardsById[id];
    const isCanonicalSingle =
      !readingCard &&
      CATALOG_BY_CANONICAL_TERM.has(id);
    if (!readingCard && !isCanonicalSingle) continue;

    const canonicalId = readingCard ? getCanonicalSrsId(readingCard) : id;
    let list = groups.get(canonicalId);
    if (!list) {
      list = [];
      groups.set(canonicalId, list);
    }
    list.push({ rawId: id, entry, readingCard });
  }

  const srsById: Record<string, SRSCardState> = {};
  const cardsById: Record<string, FlashcardData> = {};

  for (const [canonicalId, items] of groups.entries()) {
    const unlockedReadings: string[] = [];
    for (const item of items) {
      if (item.readingCard && !item.readingCard.isIrregular) {
        if (!unlockedReadings.includes(item.readingCard.displayReading)) {
          unlockedReadings.push(item.readingCard.displayReading);
        }
      }
      for (const r of item.entry.unlockedReadings ?? []) {
        if (r && !unlockedReadings.includes(r)) {
          unlockedReadings.push(r);
        }
      }
    }

    if (items.length === 1) {
      const only = items[0];
      const canonicalSrs: SRSCardState = {
        ...only.entry,
        id: canonicalId,
        completedAt: only.entry.completedAt ?? only.entry.lastReviewedAt ?? null,
        unlockedReadings:
          unlockedReadings.length > 0 ? unlockedReadings : only.entry.unlockedReadings,
        pausedReadings: only.entry.pausedReadings ?? [],
        focusedReading: only.entry.focusedReading ?? null,
        focusUntilStage: only.entry.focusUntilStage ?? null,
      };
      const resolvedCard = resolveReviewCard(canonicalId, canonicalSrs, extraCardsById);
      if (!resolvedCard) continue;
      srsById[canonicalId] = canonicalSrs;
      cardsById[canonicalId] = resolvedCard;
      continue;
    }

    // Multiple separate reading entries for the same kanji -> merge & reset to Beginner 1
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let latestReviewedAt: number | null = null;
    for (const item of items) {
      totalCorrect += item.entry.correctCount ?? 0;
      totalIncorrect += item.entry.incorrectCount ?? 0;
      const lr = item.entry.lastReviewedAt ?? item.entry.completedAt ?? null;
      if (lr !== null && (latestReviewedAt === null || lr > latestReviewedAt)) {
        latestReviewedAt = lr;
      }
    }

    const mergedSrs: SRSCardState = {
      id: canonicalId,
      stage: 'beginner_1',
      completedAt: now,
      nextReviewAt: now + 4 * HOUR_MS,
      lastReviewedAt: latestReviewedAt ?? now,
      correctCount: totalCorrect,
      incorrectCount: totalIncorrect,
      unlockedReadings: unlockedReadings.length > 0 ? unlockedReadings : undefined,
      pausedReadings: [],
      focusedReading: null,
      focusUntilStage: null,
    };
    const resolvedCard = resolveReviewCard(canonicalId, mergedSrs, extraCardsById);
    if (!resolvedCard) continue;
    srsById[canonicalId] = mergedSrs;
    cardsById[canonicalId] = resolvedCard;
  }

  return { srsById, cardsById };
}

export function getFlashcardsByLevel(level: number | string): FlashcardData[] {
  return CATALOG_BY_LEVEL.get(level) ?? [];
}

export function getLevelCardCount(level: number | string): number {
  return (CATALOG_BY_LEVEL.get(level) ?? []).length;
}

const EXACT_KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/;

export function extractKnownKanjiFromSrs(
  srsById: Record<string, SRSCardState>
): Set<string> {
  const known = new Set<string>();
  for (const cardId of Object.keys(srsById)) {
    const card = getFlashcardById(cardId);
    const term = card ? card.displayTerm : cardId.split('・')[0];
    for (const ch of Array.from(term)) {
      if (EXACT_KANJI_REGEX.test(ch)) {
        known.add(ch);
      }
    }
  }
  return known;
}

export function getEligibleYojiCards(
  srsById: Record<string, SRSCardState>
): FlashcardData[] {
  const knownKanji = extractKnownKanjiFromSrs(srsById);
  if (knownKanji.size === 0) return [];

  return YOJI_CARDS.filter((card) => {
    const chars = Array.from(card.displayTerm);
    return chars.every(
      (ch, idx) =>
        knownKanji.has(ch) || (ch === '々' && idx > 0 && knownKanji.has(chars[idx - 1]))
    );
  });
}

export function pickRandomYojiCramCards(
  srsById: Record<string, SRSCardState>,
  count = 10
): FlashcardData[] {
  const eligible = getEligibleYojiCards(srsById);
  if (eligible.length === 0) return [];
  return shuffleArray(eligible).slice(0, count);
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
  const rawSrsById: Record<string, SRSCardState> = {};

  picked.forEach((card, idx) => {
    const canonicalId = getCanonicalSrsId(card);
    const stage =
      TEST_REVIEWABLE_STAGES[Math.floor(Math.random() * TEST_REVIEWABLE_STAGES.length)];
    const existing = rawSrsById[canonicalId];
    if (existing) {
      const unlocked = Array.from(
        new Set([...(existing.unlockedReadings ?? []), card.displayReading])
      );
      rawSrsById[canonicalId] = {
        ...existing,
        unlockedReadings: unlocked,
      };
    } else {
      rawSrsById[canonicalId] = {
        ...createSeededReviewState(canonicalId, stage, now, (count - idx) * 60_000),
        unlockedReadings: card.isIrregular ? undefined : [card.displayReading],
        pausedReadings: [],
        focusedReading: null,
        focusUntilStage: null,
      };
    }
  });

  const cardsById: Record<string, FlashcardData> = {};
  for (const [canonicalId, srs] of Object.entries(rawSrsById)) {
    const resolved = resolveReviewCard(canonicalId, srs);
    if (resolved) cardsById[canonicalId] = resolved;
  }

  return { cardsById, srsById: rawSrsById };
}

export interface DictionaryWordEntry {
  key: string;
  w: string;
  r: string;
  g: string;
  pos: string;
  wkLevel: number | string | null;
  bunproLevel: number | null;
  kanjis: string[];
  kanjiReadings: { kanji: string; reading: string }[];
  isIrregular: boolean;
}

export interface DictionaryReadingGroup {
  reading: string;
  label: string;
  isIrregular: boolean;
  cardLevel: number | string | null;
  words: DictionaryWordEntry[];
}

export interface DictionaryKanjiSummary {
  kanji: string;
  meanings: string[];
  onReadings: string[];
  kunReadings: string[];
  wkKanjiLevel: number;
  firstLevel: number | string;
  firstLevelLabel: string;
  wordCount: number;
  readingCount: number;
}

export interface DictionaryKanjiSection {
  level: number | string;
  label: string;
  kanjis: DictionaryKanjiSummary[];
}

export interface DictionaryKanjiDetail {
  summary: DictionaryKanjiSummary;
  readingGroups: DictionaryReadingGroup[];
}

export interface DictionaryExampleSentence {
  sentence: string;
  translation: string;
  attribution: string;
}

interface DictionaryIndex {
  allWords: DictionaryWordEntry[];
  missingLevelWords: DictionaryWordEntry[];
  sections: DictionaryKanjiSection[];
  kanjiSummaryMap: Map<string, DictionaryKanjiSummary>;
  kanjiDetailMap: Map<string, DictionaryKanjiDetail>;
  allKanjiSummaries: DictionaryKanjiSummary[];
}

let cachedDictionaryIndex: DictionaryIndex | null = null;

function buildDictionaryIndex(): DictionaryIndex {
  if (cachedDictionaryIndex) return cachedDictionaryIndex;

  const levelOrderMap = new Map<string, number>();
  ALL_LEVELS.forEach((lvl, idx) => levelOrderMap.set(String(lvl), idx));

  const getLevelRank = (wkLevel: number | string | null, bunproLevel: number | null): number => {
    if (typeof wkLevel === 'number') return wkLevel; // 1..60
    if (typeof wkLevel === 'string' && wkLevel.startsWith('extra_')) {
      return 60 + (parseInt(wkLevel.slice(6), 10) || 60) / 100;
    }
    if (bunproLevel !== null) return 100 + (6 - bunproLevel); // 101 (N5) .. 105 (N1)
    if (wkLevel === 'joyo') return 150;
    return 999; // NOT FOUND
  };

  // 1. Merge and deduplicate all vocabulary entries by w・r
  const wordMap = new Map<string, DictionaryWordEntry>();
  const allRawVocabs = [...WK_BUNPRO_VOCAB, ...BUNPRO_EXTRA_VOCAB, ...JOYO_VOCAB];

  const extractKanjisInWord = (w: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    const chars = Array.from(w);
    for (let i = 0; i < chars.length; i++) {
      let ch = chars[i];
      if (ch === '々' && i > 0) ch = chars[i - 1];
      if (EXACT_KANJI_REGEX.test(ch) && !seen.has(ch)) {
        seen.add(ch);
        out.push(ch);
      }
    }
    return out;
  };

  for (const v of allRawVocabs) {
    const r = katakanaToHiragana(v.r);
    const key = `${v.w}・${r}`;
    const wkLvl: number | string | null =
      typeof v.wk === 'number' && v.wk >= 1 && v.wk <= 60
        ? v.wk
        : typeof v.wk === 'string' && (v.wk.startsWith('extra_') || v.wk === 'joyo')
          ? v.wk
          : null;
    const bpLvl = typeof v.bv === 'number' && v.bv >= 1 && v.bv <= 5 ? v.bv : null;

    const existing = wordMap.get(key);
    if (existing) {
      if (typeof wkLvl === 'number' && (typeof existing.wkLevel !== 'number' || wkLvl < existing.wkLevel)) {
        existing.wkLevel = wkLvl;
      } else if (wkLvl !== null && existing.wkLevel === null) {
        existing.wkLevel = wkLvl;
      }
      if (bpLvl !== null && (existing.bunproLevel === null || bpLvl > existing.bunproLevel)) {
        existing.bunproLevel = bpLvl;
      }
      if (!existing.g && v.g) existing.g = v.g;
      continue;
    }

    const decomposed = decomposeWord(v.w, r);
    const kanjiReadings: { kanji: string; reading: string }[] = [];
    const seenKR = new Set<string>();
    if (decomposed) {
      for (const part of decomposed) {
        if (!EXACT_KANJI_REGEX.test(part.kanji)) continue;
        const krKey = `${part.kanji}・${part.reading}`;
        if (!seenKR.has(krKey)) {
          seenKR.add(krKey);
          kanjiReadings.push({ kanji: part.kanji, reading: part.reading });
        }
      }
    }

    wordMap.set(key, {
      key,
      w: v.w,
      r,
      g: cleanGlossForSentence(v.g || ''),
      pos: v.pos || '',
      wkLevel: wkLvl,
      bunproLevel: bpLvl,
      kanjis: extractKanjisInWord(v.w),
      kanjiReadings,
      isIrregular: decomposed === null,
    });
  }

  const allWords = Array.from(wordMap.values()).sort((a, b) => {
    const ra = getLevelRank(a.wkLevel, a.bunproLevel);
    const rb = getLevelRank(b.wkLevel, b.bunproLevel);
    if (ra !== rb) return ra - rb;
    return a.w.localeCompare(b.w, 'ja') || a.r.localeCompare(b.r, 'ja');
  });

  const missingLevelWords = allWords.filter(
    (w) => w.wkLevel === null && w.bunproLevel === null
  );

  // 2. Group words per kanji -> reading -> DictionaryWordEntry[]
  const wordsByKanjiReading = new Map<string, Map<string, DictionaryWordEntry[]>>();
  const totalWordsByKanji = new Map<string, number>();

  for (const word of allWords) {
    if (word.kanjis.length === 0) continue;
    for (const ch of word.kanjis) {
      totalWordsByKanji.set(ch, (totalWordsByKanji.get(ch) ?? 0) + 1);
      let rMap = wordsByKanjiReading.get(ch);
      if (!rMap) {
        rMap = new Map();
        wordsByKanjiReading.set(ch, rMap);
      }

      const matchedReadings = word.kanjiReadings
        .filter((kr) => kr.kanji === ch)
        .map((kr) => kr.reading);

      if (matchedReadings.length > 0) {
        for (const reading of matchedReadings) {
          const list = rMap.get(reading) ?? [];
          list.push(word);
          rMap.set(reading, list);
        }
      } else {
        const list = rMap.get('__irregular__') ?? [];
        list.push(word);
        rMap.set('__irregular__', list);
      }
    }
  }

  // 3. Determine the FIRST level or category where each kanji appears across ALL_LEVELS
  const firstLevelByKanji = new Map<string, number | string>();
  const orderedKanjiAppeared: string[] = [];

  for (const lvl of ALL_LEVELS) {
    for (const card of CATALOG_BY_LEVEL.get(lvl) ?? []) {
      for (const ch of Array.from(card.displayTerm)) {
        if (EXACT_KANJI_REGEX.test(ch) && !firstLevelByKanji.has(ch)) {
          firstLevelByKanji.set(ch, lvl);
          orderedKanjiAppeared.push(ch);
        }
      }
    }
  }

  // Ensure every kanji present in any dictionary word also has a first level assignment
  for (const ch of totalWordsByKanji.keys()) {
    if (firstLevelByKanji.has(ch)) continue;
    const wk = WK_KANJI[ch]?.wk ?? 0;
    if (wk > 0) {
      firstLevelByKanji.set(ch, wk);
      orderedKanjiAppeared.push(ch);
    } else {
      const rMap = wordsByKanjiReading.get(ch);
      let bestLevel: number | string = 'other';
      let bestRank = Number.MAX_SAFE_INTEGER;
      if (rMap) {
        for (const words of rMap.values()) {
          for (const w of words) {
            const candidateLvl: number | string =
              w.wkLevel !== null
                ? w.wkLevel
                : w.bunproLevel !== null
                  ? `n${w.bunproLevel}`
                  : 'other';
            const rank = levelOrderMap.get(String(candidateLvl)) ?? Number.MAX_SAFE_INTEGER;
            if (rank < bestRank) {
              bestRank = rank;
              bestLevel = candidateLvl;
            }
          }
        }
      }
      firstLevelByKanji.set(ch, bestLevel);
      orderedKanjiAppeared.push(ch);
    }
  }

  // 4. Build KanjiSummary + KanjiDetail maps
  const kanjiSummaryMap = new Map<string, DictionaryKanjiSummary>();
  const kanjiDetailMap = new Map<string, DictionaryKanjiDetail>();

  for (const ch of orderedKanjiAppeared) {
    const wordCount = totalWordsByKanji.get(ch) ?? 0;
    if (wordCount === 0) continue;

    const kEntry = WK_KANJI[ch];
    const firstLevel = firstLevelByKanji.get(ch) ?? 'other';
    const rMap = wordsByKanjiReading.get(ch) ?? new Map<string, DictionaryWordEntry[]>();

    const readingGroups: DictionaryReadingGroup[] = [];
    for (const [reading, words] of rMap.entries()) {
      const isIrregular = reading === '__irregular__';
      const card = isIrregular ? undefined : getFlashcardById(`${ch}・${reading}`);
      const cardLevel = card ? card.wkLevel : null;
      readingGroups.push({
        reading,
        label: isIrregular ? 'Irregular / Ateji' : reading,
        isIrregular,
        cardLevel,
        words,
      });
    }

    readingGroups.sort((a, b) => {
      if (a.isIrregular !== b.isIrregular) return Number(a.isIrregular) - Number(b.isIrregular);
      const rankA =
        a.cardLevel !== null
          ? levelOrderMap.get(String(a.cardLevel)) ?? Number.MAX_SAFE_INTEGER
          : Number.MAX_SAFE_INTEGER - 1;
      const rankB =
        b.cardLevel !== null
          ? levelOrderMap.get(String(b.cardLevel)) ?? Number.MAX_SAFE_INTEGER
          : Number.MAX_SAFE_INTEGER - 1;
      if (rankA !== rankB) return rankA - rankB;
      if (b.words.length !== a.words.length) return b.words.length - a.words.length;
      return a.reading.localeCompare(b.reading, 'ja');
    });

    const summary: DictionaryKanjiSummary = {
      kanji: ch,
      meanings: kEntry?.m ?? [],
      onReadings: kEntry?.on ?? [],
      kunReadings: kEntry?.kun ?? [],
      wkKanjiLevel: kEntry?.wk ?? 0,
      firstLevel,
      firstLevelLabel: getLevelLabel(firstLevel),
      wordCount,
      readingCount: readingGroups.length,
    };

    kanjiSummaryMap.set(ch, summary);
    kanjiDetailMap.set(ch, { summary, readingGroups });
  }

  // 5. Group kanji summaries into ALL_LEVELS sections
  const sectionMap = new Map<string, DictionaryKanjiSummary[]>();
  for (const lvl of ALL_LEVELS) {
    sectionMap.set(String(lvl), []);
  }
  for (const summary of kanjiSummaryMap.values()) {
    const key = String(summary.firstLevel);
    const arr = sectionMap.get(key);
    if (arr) arr.push(summary);
  }

  const sections: DictionaryKanjiSection[] = [];
  const allKanjiSummaries: DictionaryKanjiSummary[] = [];
  for (const lvl of ALL_LEVELS) {
    const kanjis = sectionMap.get(String(lvl)) ?? [];
    if (kanjis.length === 0) continue;
    sections.push({
      level: lvl,
      label: getLevelLabel(lvl),
      kanjis,
    });
    allKanjiSummaries.push(...kanjis);
  }

  cachedDictionaryIndex = {
    allWords,
    missingLevelWords,
    sections,
    kanjiSummaryMap,
    kanjiDetailMap,
    allKanjiSummaries,
  };
  return cachedDictionaryIndex;
}

export function getDictionarySections(): DictionaryKanjiSection[] {
  return buildDictionaryIndex().sections;
}

export function getDictionaryKanjiDetail(kanji: string): DictionaryKanjiDetail | null {
  return buildDictionaryIndex().kanjiDetailMap.get(kanji) ?? null;
}

export function getDictionaryMissingLevelWords(): DictionaryWordEntry[] {
  return buildDictionaryIndex().missingLevelWords;
}

export function getDictionaryStats(): { totalKanji: number; totalWords: number; missingLevelCount: number } {
  const idx = buildDictionaryIndex();
  return {
    totalKanji: idx.allKanjiSummaries.length,
    totalWords: idx.allWords.length,
    missingLevelCount: idx.missingLevelWords.length,
  };
}

export function getDictionaryWordExamples(word: string, reading: string): DictionaryExampleSentence[] {
  const out: DictionaryExampleSentence[] = [];
  const seen = new Set<string>();

  const sources: { list: RawTatoebaTuple[]; attr: string }[] = [
    { list: TATOEBA_POOL[word] ?? [], attr: 'Tatoeba' },
    { list: WIKI_PLACE_POOL[word] ?? [], attr: 'Wikipedia' },
  ];

  for (const { list, attr } of sources) {
    for (const [surface, trans, eng] of list) {
      const { plain } = parseTatoebaTranscription(trans, surface, reading);
      if (!seen.has(plain)) {
        seen.add(plain);
        out.push({ sentence: plain, translation: eng, attribution: attr });
      }
      if (out.length >= 2) return out;
    }
  }
  return out;
}

export function searchDictionary(rawQuery: string): {
  kanjis: DictionaryKanjiSummary[];
  words: DictionaryWordEntry[];
} {
  const idx = buildDictionaryIndex();
  const q = rawQuery.trim();
  if (!q) return { kanjis: [], words: [] };

  const qLower = q.toLowerCase();
  const qHira = katakanaToHiragana(qLower);
  const queryHasKanji = EXACT_KANJI_REGEX.test(q);
  const queryIsAscii = /^[a-z0-9\s\-']+$/i.test(q);

  // 1. Match words
  const exactWords: DictionaryWordEntry[] = [];
  const prefixWords: DictionaryWordEntry[] = [];
  const containsWords: DictionaryWordEntry[] = [];

  for (const w of idx.allWords) {
    const wMatchExact = w.w === q || w.r === qHira;
    if (wMatchExact) {
      exactWords.push(w);
      continue;
    }
    if (w.w.startsWith(q) || w.r.startsWith(qHira)) {
      prefixWords.push(w);
      continue;
    }
    if (w.w.includes(q) || w.r.includes(qHira)) {
      containsWords.push(w);
      continue;
    }
    if (queryIsAscii && w.g.toLowerCase().includes(qLower)) {
      containsWords.push(w);
    }
  }

  const matchedWords = [...exactWords, ...prefixWords, ...containsWords];

  // 2. Match kanji directly from query characters, meanings, readings, or top matched words
  const kanjiResults: DictionaryKanjiSummary[] = [];
  const seenKanji = new Set<string>();
  const pushKanji = (ch: string) => {
    if (seenKanji.has(ch)) return;
    const summary = idx.kanjiSummaryMap.get(ch);
    if (summary) {
      seenKanji.add(ch);
      kanjiResults.push(summary);
    }
  };

  if (queryHasKanji) {
    for (const ch of Array.from(q)) {
      if (EXACT_KANJI_REGEX.test(ch)) pushKanji(ch);
    }
  }

  for (const k of idx.allKanjiSummaries) {
    if (k.kanji === q) pushKanji(k.kanji);
  }

  if (!queryHasKanji) {
    // Match kanji appearing in exact word matches first (e.g. searching "ごちそう" surfaces 馳, 走)
    for (const w of exactWords) {
      for (const ch of w.kanjis) pushKanji(ch);
    }
    // Match kanji on/kun readings or English meanings
    for (const k of idx.allKanjiSummaries) {
      if (seenKanji.has(k.kanji)) continue;
      if (queryIsAscii) {
        if (k.meanings.some((m) => m.toLowerCase().includes(qLower))) {
          pushKanji(k.kanji);
        }
      } else {
        const readings = [...k.onReadings, ...k.kunReadings].map((r) =>
          cleanReadingStem(r)
        );
        if (readings.some((r) => r === qHira)) {
          pushKanji(k.kanji);
        }
      }
    }
    // Also surface kanji from prefix word matches
    for (const w of prefixWords.slice(0, 20)) {
      for (const ch of w.kanjis) pushKanji(ch);
    }
  }

  return {
    kanjis: kanjiResults.slice(0, 48),
    words: matchedWords.slice(0, 250),
  };
}

export interface ExclusiveWordKanjiAnalyticsItem {
  word: DictionaryWordEntry;
  kanjis: string[];
  kind: 'single' | 'pair';
  words: DictionaryWordEntry[];
}

export interface SharedWordUniqueKanjiAnalyticsItem {
  kanji: string;
  word: DictionaryWordEntry;
  otherKanjis: { kanji: string; totalWords: number }[];
}

export interface OneSidedKanjiDependencyItem {
  kanji: string;
  primaryWord: DictionaryWordEntry;
  words: DictionaryWordEntry[];
  requiredPartners: { kanji: string; totalWords: number }[];
}

export interface KanjiAnalyticsData {
  exclusiveSinglesAndPairs: ExclusiveWordKanjiAnalyticsItem[];
  uniqueKanjiWithSharedOthers: SharedWordUniqueKanjiAnalyticsItem[];
  oneSidedDependencies: OneSidedKanjiDependencyItem[];
  totalDistinctKanji: number;
  totalDistinctWords: number;
}

let cachedAnalytics: KanjiAnalyticsData | null = null;

export function getKanjiAnalytics(): KanjiAnalyticsData {
  if (cachedAnalytics) return cachedAnalytics;

  const idx = buildDictionaryIndex();
  const primaryWordBySurface = new Map<string, DictionaryWordEntry>();
  const wordsSetByKanji = new Map<string, Set<string>>();

  for (const entry of idx.allWords) {
    if (!primaryWordBySurface.has(entry.w)) {
      primaryWordBySurface.set(entry.w, entry);
    }
    for (const ch of entry.kanjis) {
      let set = wordsSetByKanji.get(ch);
      if (!set) {
        set = new Set<string>();
        wordsSetByKanji.set(ch, set);
      }
      set.add(entry.w);
    }
  }

  const exclusiveSinglesAndPairs: ExclusiveWordKanjiAnalyticsItem[] = [];
  const uniqueKanjiWithSharedOthers: SharedWordUniqueKanjiAnalyticsItem[] = [];
  const oneSidedDependencies: OneSidedKanjiDependencyItem[] = [];
  const seenExclusiveSurface = new Set<string>();
  const kanjisByMultiWordSignature = new Map<string, string[]>();

  for (const [kanji, wordSet] of wordsSetByKanji.entries()) {
    if (wordSet.size > 1) {
      const signature = Array.from(wordSet).sort().join('\0');
      let list = kanjisByMultiWordSignature.get(signature);
      if (!list) {
        list = [];
        kanjisByMultiWordSignature.set(signature, list);
      }
      list.push(kanji);
      continue;
    }

    if (wordSet.size !== 1) continue;
    const surface = Array.from(wordSet)[0];
    const word = primaryWordBySurface.get(surface);
    if (!word || word.kanjis.length === 0) continue;

    const allKanjisExclusive = word.kanjis.every(
      (ch) => (wordsSetByKanji.get(ch)?.size ?? 0) === 1
    );

    if (allKanjisExclusive) {
      if (!seenExclusiveSurface.has(surface)) {
        seenExclusiveSurface.add(surface);
        exclusiveSinglesAndPairs.push({
          word,
          kanjis: word.kanjis,
          kind: word.kanjis.length === 1 ? 'single' : 'pair',
          words: [word],
        });
      }
    } else {
      const otherKanjis = word.kanjis
        .filter((ch) => ch !== kanji)
        .map((ch) => ({
          kanji: ch,
          totalWords: wordsSetByKanji.get(ch)?.size ?? 0,
        }));
      uniqueKanjiWithSharedOthers.push({
        kanji,
        word,
        otherKanjis,
      });
    }
  }

  const exclusiveMultiWordKanjis = new Set<string>();

  // Kanji that appear in 2+ words, but ALWAYS exclusively together across that exact word set
  for (const [signature, groupKanjis] of kanjisByMultiWordSignature.entries()) {
    if (groupKanjis.length < 2) continue;
    const surfaces = signature.split('\0');
    const groupWords = surfaces
      .map((s) => primaryWordBySurface.get(s))
      .filter((w): w is DictionaryWordEntry => Boolean(w))
      .sort((a, b) => a.w.length - b.w.length || a.w.localeCompare(b.w, 'ja'));
    if (groupWords.length === 0) continue;

    const primaryWord = groupWords[0];
    const groupKanjiSet = new Set(groupKanjis);
    const orderedKanjis: string[] = [];
    for (const ch of primaryWord.kanjis) {
      if (groupKanjiSet.has(ch) && !orderedKanjis.includes(ch)) {
        orderedKanjis.push(ch);
      }
    }
    for (const ch of groupKanjis) {
      if (!orderedKanjis.includes(ch)) {
        orderedKanjis.push(ch);
      }
    }

    for (const ch of orderedKanjis) {
      exclusiveMultiWordKanjis.add(ch);
    }

    exclusiveSinglesAndPairs.push({
      word: primaryWord,
      kanjis: orderedKanjis,
      kind: 'pair',
      words: groupWords,
    });
  }

  // Kanji in 2+ words that never appear without a broader partner kanji (one-sided dependency)
  for (const [kanji, wordSet] of wordsSetByKanji.entries()) {
    if (wordSet.size < 2 || exclusiveMultiWordKanjis.has(kanji)) continue;
    const surfaces = Array.from(wordSet);
    const requiredPartners: { kanji: string; totalWords: number }[] = [];

    for (const [partner, partnerSet] of wordsSetByKanji.entries()) {
      if (partner === kanji || partnerSet.size <= wordSet.size) continue;
      if (surfaces.every((s) => partnerSet.has(s))) {
        requiredPartners.push({ kanji: partner, totalWords: partnerSet.size });
      }
    }

    if (requiredPartners.length === 0) continue;

    const words = surfaces
      .map((s) => primaryWordBySurface.get(s))
      .filter((w): w is DictionaryWordEntry => Boolean(w))
      .sort((a, b) => a.w.length - b.w.length || a.w.localeCompare(b.w, 'ja'));
    if (words.length === 0) continue;

    oneSidedDependencies.push({
      kanji,
      primaryWord: words[0],
      words,
      requiredPartners,
    });
  }

  cachedAnalytics = {
    exclusiveSinglesAndPairs,
    uniqueKanjiWithSharedOthers,
    oneSidedDependencies,
    totalDistinctKanji: wordsSetByKanji.size,
    totalDistinctWords: primaryWordBySurface.size,
  };
  return cachedAnalytics;
}

export interface ExceptionAnalyticsItem {
  id: string;
  displayTerm: string;
  displayReading: string;
  wkLevel: number | string;
  levelLabel: string;
  kind: 'exception' | 'rare_reading';
  status: 'removed' | 'kept_only_kanji';
  soleKanjiReasons: string[];
  kanjis: string[];
  vocabCount: number;
  words: { w: string; r: string; g: string }[];
}

export interface ExceptionsAnalyticsData {
  exceptions: ExceptionAnalyticsItem[];
  rareReadings: ExceptionAnalyticsItem[];
  mergedPairs: MergedPairCardRecord[];
  counts: {
    exceptionsTotal: number;
    exceptionsRemoved: number;
    exceptionsKept: number;
    rareTotal: number;
    rareRemoved: number;
    rareKept: number;
    pairsMergedCount: number;
    totalCardsSaved: number;
  };
}

let cachedExceptionsAnalytics: ExceptionsAnalyticsData | null = null;

export function getExceptionsAnalytics(): ExceptionsAnalyticsData {
  if (cachedExceptionsAnalytics) return cachedExceptionsAnalytics;

  const mapRecord = (
    raw: ExceptionRecordRaw | RareReadingRecordRaw,
    kind: 'exception' | 'rare_reading'
  ): ExceptionAnalyticsItem => {
    const { acc, status, soleKanjiReasons } = raw;
    return {
      id: acc.id,
      displayTerm: acc.displayTerm,
      displayReading: acc.displayReading,
      wkLevel: acc.wkLevel,
      levelLabel: getLevelLabel(acc.wkLevel),
      kind,
      status,
      soleKanjiReasons,
      kanjis: Array.from(acc.displayTerm).filter((ch) => KANJI_CHAR_REGEX.test(ch)),
      vocabCount: acc.vocabs.length,
      words: acc.vocabs.map((v) => ({
        w: v.w,
        r: katakanaToHiragana(v.r),
        g: v.g,
      })),
    };
  };

  const sortItems = (a: ExceptionAnalyticsItem, b: ExceptionAnalyticsItem) =>
    getCatalogLevelSortRank(a.wkLevel) - getCatalogLevelSortRank(b.wkLevel) ||
    a.displayTerm.localeCompare(b.displayTerm, 'ja') ||
    a.displayReading.localeCompare(b.displayReading, 'ja');

  const exceptions = RAW_EXCEPTION_RECORDS.map((r) => mapRecord(r, 'exception')).sort(sortItems);
  const rareReadings = RAW_RARE_READING_RECORDS.map((r) => mapRecord(r, 'rare_reading')).sort(
    sortItems
  );

  const exceptionsRemoved = exceptions.filter((e) => e.status === 'removed').length;
  const exceptionsKept = exceptions.length - exceptionsRemoved;
  const rareRemoved = rareReadings.filter((r) => r.status === 'removed').length;
  const rareKept = rareReadings.length - rareRemoved;
  const pairsSaved = MERGED_PAIR_RECORDS.reduce(
    (sum, p) => sum + Math.max(0, p.replacedCardIds.length - 1),
    0
  );

  cachedExceptionsAnalytics = {
    exceptions,
    rareReadings,
    mergedPairs: MERGED_PAIR_RECORDS,
    counts: {
      exceptionsTotal: exceptions.length,
      exceptionsRemoved,
      exceptionsKept,
      rareTotal: rareReadings.length,
      rareRemoved,
      rareKept,
      pairsMergedCount: MERGED_PAIR_RECORDS.length,
      totalCardsSaved: exceptionsRemoved + rareRemoved + pairsSaved,
    },
  };

  return cachedExceptionsAnalytics;
}

export interface SentenceSourceSummary {
  attribution: string;
  assignments: number;
  uniqueSentences: number;
  cardsCovered: number;
}

export interface SentenceTierSummary {
  key: string;
  label: string;
  cardCount: number;
  cardsWithReal: number;
  cardsWithTwoPlusReal: number;
  zeroRealCount: number;
  realAssignments: number;
  tatoebaCount: number;
  wikiCount: number;
  curatedCount: number;
  aiCount: number;
  sharedSlotCount: number;
}

export interface SharedSentenceCardRef {
  id: string;
  displayTerm: string;
  displayReading: string;
  wkLevel: number | string;
  levelLabel: string;
  targetWord: string;
  gloss: string;
}

export interface SharedSentenceFact {
  sentence: string;
  attribution: string;
  english: string;
  hasFullTranslation: boolean;
  targetWords: string[];
  embeddedKanjiCardCount: number;
  cardRefs: SharedSentenceCardRef[];
}

export interface OverlapBucketSummary {
  key: string;
  label: string;
  uniqueSentences: number;
  assignments: number;
}

export interface SentenceAnalyticsData {
  totalCards: number;
  yojiCardCount: number;
  cardsWithReal: number;
  cardsWithTwoPlusReal: number;
  cardsWithZeroReal: number;
  cardsUnderTarget: number;
  totalAssignments: number;
  totalRealAssignments: number;
  totalAiAssignments: number;
  uniqueSentences: number;
  uniqueRealSentences: number;
  uniqueAiSentences: number;
  realReuseMultiplier: number;
  avgSentencesPerCard: number;
  avgRealPerCard: number;
  sourceBreakdown: SentenceSourceSummary[];
  poolStats: {
    tatoebaVocabKeys: number;
    tatoebaTotalEntries: number;
    wikiVocabKeys: number;
    wikiTotalEntries: number;
    bothPoolsVocabKeys: number;
    multiCardVocabWords: number;
    avgCardsPerMultiCardVocab: number;
  };
  cardSourceMix: {
    tatoebaOnly: number;
    wikipediaOnly: number;
    curatedOnly: number;
    mixedReal: number;
    aiOnly: number;
  };
  matchingFacts: {
    kanaFallbackAssignments: number;
    cardsHelpedByKanaFallback: number;
    totalEmbeddedKanjiUnits: number;
    avgEmbeddedKanjiPerRealSentence: number;
    realSentencesWithMultiKanjiUnits: number;
    untranslatedWikiUnique: number;
  };
  overlapDistribution: OverlapBucketSummary[];
  sharedSentences: SharedSentenceFact[];
  tierBreakdown: SentenceTierSummary[];
}

let cachedSentenceAnalytics: SentenceAnalyticsData | null = null;

function getTierInfo(level: number | string): { key: string; label: string } {
  if (level === 'yoji') return { key: 'yoji', label: '四字熟語 (Yoji)' };
  if (level === 'joyo') return { key: 'joyo', label: 'Jōyō Section' };
  if (level === 'other') return { key: 'other', label: 'Other Common' };
  if (typeof level === 'string' && level.startsWith('extra_')) {
    return { key: 'wk_extra', label: 'WK Extra 10–60' };
  }
  if (typeof level === 'string' && /^n[1-5]$/.test(level)) {
    return { key: 'bunpro', label: 'Bunpro N5–N1' };
  }
  if (typeof level === 'number') {
    if (level <= 10) return { key: 'wk_1_10', label: 'WK 1–10' };
    if (level <= 20) return { key: 'wk_11_20', label: 'WK 11–20' };
    if (level <= 30) return { key: 'wk_21_30', label: 'WK 21–30' };
    return { key: 'wk_31_60', label: 'WK 31–60' };
  }
  return { key: 'other', label: 'Other Common' };
}

export function getSentenceAnalytics(): SentenceAnalyticsData {
  if (cachedSentenceAnalytics) return cachedSentenceAnalytics;

  const idx = buildDictionaryIndex();
  const cards: FlashcardData[] = [];
  for (const lvl of ALL_LEVELS) {
    for (const card of getFlashcardsByLevel(lvl)) {
      cards.push(card);
    }
  }

  let cardsWithReal = 0;
  let cardsWithTwoPlusReal = 0;
  let cardsWithZeroReal = 0;
  let cardsUnderTarget = 0;
  let totalAssignments = 0;
  let totalRealAssignments = 0;
  let totalAiAssignments = 0;
  let kanaFallbackAssignments = 0;
  let cardsHelpedByKanaFallback = 0;

  const cardSourceMix = {
    tatoebaOnly: 0,
    wikipediaOnly: 0,
    curatedOnly: 0,
    mixedReal: 0,
    aiOnly: 0,
  };

  const uniqueAllSentenceSet = new Set<string>();
  const uniqueAiSentenceSet = new Set<string>();

  const sourceStatsMap = new Map<
    string,
    { assignments: number; unique: Set<string>; cards: Set<string> }
  >();
  const ensureSource = (attr: string) => {
    let entry = sourceStatsMap.get(attr);
    if (!entry) {
      entry = { assignments: 0, unique: new Set(), cards: new Set() };
      sourceStatsMap.set(attr, entry);
    }
    return entry;
  };

  interface UniqueRealTracker {
    sentence: string;
    attribution: string;
    english: string;
    hasFullTranslation: boolean;
    targetWords: Set<string>;
    embeddedKanjiCards: Set<string>;
    cardRefs: SharedSentenceCardRef[];
    seenCardIds: Set<string>;
  }

  const realBySentence = new Map<string, UniqueRealTracker>();

  const TIER_ORDER = [
    { key: 'wk_1_10', label: 'WK 1–10' },
    { key: 'wk_11_20', label: 'WK 11–20' },
    { key: 'wk_21_30', label: 'WK 21–30' },
    { key: 'wk_31_60', label: 'WK 31–60' },
    { key: 'wk_extra', label: 'WK Extra 10–60' },
    { key: 'bunpro', label: 'Bunpro N5–N1' },
    { key: 'joyo', label: 'Jōyō Section' },
    { key: 'other', label: 'Other Common' },
  ];

  const tierMap = new Map<string, SentenceTierSummary>();
  for (const t of TIER_ORDER) {
    tierMap.set(t.key, {
      key: t.key,
      label: t.label,
      cardCount: 0,
      cardsWithReal: 0,
      cardsWithTwoPlusReal: 0,
      zeroRealCount: 0,
      realAssignments: 0,
      tatoebaCount: 0,
      wikiCount: 0,
      curatedCount: 0,
      aiCount: 0,
      sharedSlotCount: 0,
    });
  }

  const collectCardSentence = (card: FlashcardData, isMainCatalog: boolean) => {
    const tierInfo = getTierInfo(card.wkLevel);
    const tier = tierMap.get(tierInfo.key);
    if (tier) tier.cardCount++;

    let realCount = 0;
    let tatoebaCount = 0;
    let nadeshikoCount = 0;
    let immersionKitCount = 0;
    let wiktionaryCount = 0;
    let tedCount = 0;
    let kfttCount = 0;
    let wikiCount = 0;
    let curatedCount = 0;
    let aiCount = 0;
    let cardHasKanaFallback = false;
    const cardHasKanji = EXACT_KANJI_REGEX.test(card.displayTerm);

    for (const s of card.sentences) {
      const attr = s.attribution ?? 'AI Generated';
      const isReal = attr !== 'AI Generated';
      if (isMainCatalog) {
        totalAssignments++;
        uniqueAllSentenceSet.add(s.sentence);
      }

      const srcEntry = ensureSource(attr);
      if (isMainCatalog) {
        srcEntry.assignments++;
        srcEntry.unique.add(s.sentence);
        srcEntry.cards.add(card.id);
      }

      if (isReal) {
        realCount++;
        if (isMainCatalog) totalRealAssignments++;
        if (attr === 'Tatoeba') tatoebaCount++;
        else if (attr === 'Nadeshiko') nadeshikoCount++;
        else if (attr === 'ImmersionKit') immersionKitCount++;
        else if (attr === 'Wiktionary') wiktionaryCount++;
        else if (attr === 'TED2020') tedCount++;
        else if (attr === 'KFTT') kfttCount++;
        else if (attr === 'Wikipedia') wikiCount++;
        else if (attr === 'Curated') curatedCount++;

        if (isMainCatalog && cardHasKanji && s.targetWord && !EXACT_KANJI_REGEX.test(s.targetWord)) {
          kanaFallbackAssignments++;
          cardHasKanaFallback = true;
        }

        if (isMainCatalog) {
          let tracker = realBySentence.get(s.sentence);
          if (!tracker) {
            const embeddedKanjiCards = new Set<string>();
            for (const seg of s.segments) {
              for (const unit of seg.units ?? []) {
                if (unit.isKanji && unit.cardId) {
                  embeddedKanjiCards.add(unit.cardId);
                }
              }
            }
            const englishPlain = s.translation.map((t) => t.text).join('').trim();
            const hasFullTranslation =
              s.translation.length > 0 &&
              s.translation.some((seg) => !seg.isTarget && seg.text.trim().length > 0);

            tracker = {
              sentence: s.sentence,
              attribution: attr,
              english: englishPlain,
              hasFullTranslation,
              targetWords: new Set<string>(),
              embeddedKanjiCards,
              cardRefs: [],
              seenCardIds: new Set<string>(),
            };
            realBySentence.set(s.sentence, tracker);
          }
          if (s.targetWord) tracker.targetWords.add(s.targetWord);
          if (!tracker.seenCardIds.has(card.id)) {
            tracker.seenCardIds.add(card.id);
            tracker.cardRefs.push({
              id: card.id,
              displayTerm: card.displayTerm,
              displayReading: card.displayReading,
              wkLevel: card.wkLevel,
              levelLabel: getLevelLabel(card.wkLevel),
              targetWord: s.targetWord,
              gloss: s.gloss,
            });
          }
        }
      } else {
        aiCount++;
        if (isMainCatalog) {
          totalAiAssignments++;
          uniqueAiSentenceSet.add(s.sentence);
        }
      }
    }

    if (tier) {
      if (realCount > 0) tier.cardsWithReal++;
      else tier.zeroRealCount++;
      if (realCount >= 2) tier.cardsWithTwoPlusReal++;
      tier.realAssignments += realCount;
      tier.tatoebaCount += tatoebaCount;
      tier.wikiCount += wikiCount;
      tier.curatedCount += curatedCount;
      tier.aiCount += aiCount;
    }

    if (!isMainCatalog) return;

    if (cardHasKanaFallback) cardsHelpedByKanaFallback++;
    if (realCount > 0) cardsWithReal++;
    else cardsWithZeroReal++;
    if (realCount >= 2) cardsWithTwoPlusReal++;
    if (realCount < 5) {
      cardsUnderTarget++;
    }

    const activeSources = [
      tatoebaCount > 0,
      wikiCount > 0,
      curatedCount > 0,
      nadeshikoCount > 0,
      immersionKitCount > 0,
      wiktionaryCount > 0,
      tedCount > 0,
      kfttCount > 0,
    ].filter(Boolean).length;

    if (realCount === 0) {
      cardSourceMix.aiOnly++;
    } else if (activeSources >= 2) {
      cardSourceMix.mixedReal++;
    } else if (tatoebaCount > 0) {
      cardSourceMix.tatoebaOnly++;
    } else if (wikiCount > 0) {
      cardSourceMix.wikipediaOnly++;
    } else if (curatedCount > 0) {
      cardSourceMix.curatedOnly++;
    } else {
      cardSourceMix.mixedReal++;
    }
  };

  for (const card of cards) {
    collectCardSentence(card, true);
  }

  // Count shared slot frequency per curriculum tier after realBySentence is fully populated
  for (const card of cards) {
    const tierInfo = getTierInfo(card.wkLevel);
    const tier = tierMap.get(tierInfo.key);
    if (!tier) continue;
    for (const s of card.sentences) {
      if ((s.attribution ?? 'AI Generated') === 'AI Generated') continue;
      const tracker = realBySentence.get(s.sentence);
      if (tracker && tracker.cardRefs.length >= 2) {
        tier.sharedSlotCount++;
      }
    }
  }

  // Also summarize Yojijukugo separately as an extra tier row
  const yojiTier: SentenceTierSummary = {
    key: 'yoji',
    label: '四字熟語 (Yoji)',
    cardCount: 0,
    cardsWithReal: 0,
    cardsWithTwoPlusReal: 0,
    zeroRealCount: 0,
    realAssignments: 0,
    tatoebaCount: 0,
    wikiCount: 0,
    curatedCount: 0,
    aiCount: 0,
    sharedSlotCount: 0,
  };
  tierMap.set('yoji', yojiTier);
  for (const yCard of YOJI_CARDS) {
    collectCardSentence(yCard, false);
  }

  // Overlap distribution & shared sentences explorer
  const buckets = {
    b1: { key: '1', label: '1 card (exclusive)', uniqueSentences: 0, assignments: 0 },
    b2: { key: '2', label: '2 cards', uniqueSentences: 0, assignments: 0 },
    b3: { key: '3', label: '3 cards', uniqueSentences: 0, assignments: 0 },
    b4_5: { key: '4-5', label: '4–5 cards', uniqueSentences: 0, assignments: 0 },
    b6: { key: '6+', label: '6+ cards', uniqueSentences: 0, assignments: 0 },
  };

  let totalEmbeddedKanjiUnits = 0;
  let realSentencesWithMultiKanjiUnits = 0;
  let untranslatedWikiUnique = 0;
  const sharedSentences: SharedSentenceFact[] = [];

  for (const tracker of realBySentence.values()) {
    const count = tracker.cardRefs.length;
    totalEmbeddedKanjiUnits += tracker.embeddedKanjiCards.size;
    if (tracker.embeddedKanjiCards.size >= 2) {
      realSentencesWithMultiKanjiUnits++;
    }
    if (tracker.attribution === 'Wikipedia' && !tracker.hasFullTranslation) {
      untranslatedWikiUnique++;
    }

    if (count === 1) {
      buckets.b1.uniqueSentences++;
      buckets.b1.assignments += count;
    } else if (count === 2) {
      buckets.b2.uniqueSentences++;
      buckets.b2.assignments += count;
    } else if (count === 3) {
      buckets.b3.uniqueSentences++;
      buckets.b3.assignments += count;
    } else if (count <= 5) {
      buckets.b4_5.uniqueSentences++;
      buckets.b4_5.assignments += count;
    } else {
      buckets.b6.uniqueSentences++;
      buckets.b6.assignments += count;
    }

    if (count >= 2) {
      sharedSentences.push({
        sentence: tracker.sentence,
        attribution: tracker.attribution,
        english: tracker.english,
        hasFullTranslation: tracker.hasFullTranslation,
        targetWords: Array.from(tracker.targetWords),
        embeddedKanjiCardCount: tracker.embeddedKanjiCards.size,
        cardRefs: tracker.cardRefs,
      });
    }
  }

  sharedSentences.sort(
    (a, b) =>
      b.cardRefs.length - a.cardRefs.length ||
      b.embeddedKanjiCardCount - a.embeddedKanjiCardCount ||
      a.sentence.localeCompare(b.sentence, 'ja')
  );

  // Pool overlap stats
  const tatoebaKeys = Object.keys(TATOEBA_POOL);
  const wikiKeys = Object.keys(WIKI_PLACE_POOL);
  const wikiKeySet = new Set(wikiKeys);

  let tatoebaTotalEntries = 0;
  let bothPoolsVocabKeys = 0;
  for (const key of tatoebaKeys) {
    tatoebaTotalEntries += (TATOEBA_POOL[key] ?? []).length;
    if (wikiKeySet.has(key)) bothPoolsVocabKeys++;
  }
  let wikiTotalEntries = 0;
  for (const key of wikiKeys) {
    wikiTotalEntries += (WIKI_PLACE_POOL[key] ?? []).length;
  }

  let multiCardVocabWords = 0;
  let multiCardVocabCardLinks = 0;
  for (const word of idx.allWords) {
    const distinctCardIds = new Set<string>();
    for (const kr of word.kanjiReadings) {
      if (kr.kanji && kr.reading) {
        distinctCardIds.add(`${kr.kanji}・${kr.reading}`);
      }
    }
    if (distinctCardIds.size >= 2) {
      multiCardVocabWords++;
      multiCardVocabCardLinks += distinctCardIds.size;
    }
  }

  const SOURCE_ORDER = [
    'Tatoeba',
    'Nadeshiko',
    'ImmersionKit',
    'Wiktionary',
    'TED2020',
    'KFTT',
    'Wikipedia',
    'Curated',
    'AI Generated',
  ];
  const sourceBreakdown: SentenceSourceSummary[] = SOURCE_ORDER.filter((attr) =>
    sourceStatsMap.has(attr)
  ).map((attr) => {
    const entry = sourceStatsMap.get(attr)!;
    return {
      attribution: attr,
      assignments: entry.assignments,
      uniqueSentences: entry.unique.size,
      cardsCovered: entry.cards.size,
    };
  });

  const uniqueRealCount = realBySentence.size;

  cachedSentenceAnalytics = {
    totalCards: cards.length,
    yojiCardCount: YOJI_CARDS.length,
    cardsWithReal,
    cardsWithTwoPlusReal,
    cardsWithZeroReal,
    cardsUnderTarget,
    totalAssignments,
    totalRealAssignments,
    totalAiAssignments,
    uniqueSentences: uniqueAllSentenceSet.size,
    uniqueRealSentences: uniqueRealCount,
    uniqueAiSentences: uniqueAiSentenceSet.size,
    realReuseMultiplier: uniqueRealCount > 0 ? totalRealAssignments / uniqueRealCount : 1,
    avgSentencesPerCard: cards.length > 0 ? totalAssignments / cards.length : 0,
    avgRealPerCard: cards.length > 0 ? totalRealAssignments / cards.length : 0,
    sourceBreakdown,
    poolStats: {
      tatoebaVocabKeys: tatoebaKeys.length,
      tatoebaTotalEntries,
      wikiVocabKeys: wikiKeys.length,
      wikiTotalEntries,
      bothPoolsVocabKeys,
      multiCardVocabWords,
      avgCardsPerMultiCardVocab:
        multiCardVocabWords > 0 ? multiCardVocabCardLinks / multiCardVocabWords : 0,
    },
    cardSourceMix,
    matchingFacts: {
      kanaFallbackAssignments,
      cardsHelpedByKanaFallback,
      totalEmbeddedKanjiUnits,
      avgEmbeddedKanjiPerRealSentence:
        uniqueRealCount > 0 ? totalEmbeddedKanjiUnits / uniqueRealCount : 0,
      realSentencesWithMultiKanjiUnits,
      untranslatedWikiUnique,
    },
    overlapDistribution: [buckets.b1, buckets.b2, buckets.b3, buckets.b4_5, buckets.b6],
    sharedSentences,
    tierBreakdown: [...TIER_ORDER.map((t) => tierMap.get(t.key)!), yojiTier],
  };

  return cachedSentenceAnalytics;
}

export interface RawJoyoEntry {
  c: string;
  g: number;
  j: number | null;
  f: number | null;
  s: number;
  wk: number | null;
  on: string[];
  kun: string[];
  m: string[];
}

export type JoyoKanjiStatus = 'active' | 'raw_vocab_only' | 'yoji_only' | 'not_in_vocab';

export interface JoyoKanjiWordRef {
  w: string;
  r: string;
  g: string;
  levelLabel: string;
}

export interface JoyoKanjiItem {
  kanji: string;
  grade: number;
  gradeLabel: string;
  isKyoiku: boolean;
  jlpt: number | null;
  freq: number | null;
  strokes: number;
  wkKanjiLevel: number | null;
  onReadings: string[];
  kunReadings: string[];
  meanings: string[];
  status: JoyoKanjiStatus;
  inCardFronts: boolean;
  inVocabTargets: boolean;
  activeCardCount: number;
  activeCardIds: string[];
  inDictionary: boolean;
  sampleRawWords: JoyoKanjiWordRef[];
  sampleYojiWords: { w: string; r: string; g: string }[];
}

export interface JoyoNonJoyoItem {
  kanji: string;
  activeCardCount: number;
  activeCardIds: string[];
  wkKanjiLevel: number;
  onReadings: string[];
  kunReadings: string[];
  meanings: string[];
  inDictionary: boolean;
}

export interface JoyoGradeSummary {
  gradeKey: string;
  label: string;
  totalCount: number;
  coveredCount: number;
  missingCount: number;
  coveragePct: number;
  rawVocabMissing: number;
  yojiOnlyMissing: number;
  notInVocabMissing: number;
}

export interface JoyoAnalyticsData {
  totalJoyo: number;
  coveredCount: number;
  coveredFrontOnlyCount: number;
  missingCount: number;
  coveragePct: number;
  kyoikuTotal: number;
  kyoikuCovered: number;
  kyoikuMissing: number;
  secondaryTotal: number;
  secondaryCovered: number;
  secondaryMissing: number;
  missingBreakdown: {
    rawVocabOnly: number;
    yojiOnly: number;
    notInVocab: number;
    hasWkLevel: number;
    jlptN1: number;
    jlptNone: number;
  };
  nonJoyoActiveCount: number;
  gradeBreakdown: JoyoGradeSummary[];
  allJoyoItems: JoyoKanjiItem[];
  missingItems: JoyoKanjiItem[];
  coveredItems: JoyoKanjiItem[];
  nonJoyoActiveItems: JoyoNonJoyoItem[];
}

const JOYO_KANJI_MAP: Record<string, RawJoyoEntry> =
  joyoKanjiRaw as unknown as Record<string, RawJoyoEntry>;

function getJoyoGradeLabel(grade: number): string {
  if (grade >= 1 && grade <= 6) return `Grade ${grade}`;
  return 'Secondary (Jōyō)';
}

const JOYO_VARIANT_EQUIVALENTS: Record<string, string[]> = {
  '頰': ['頬'],
  '塡': ['填'],
};

let cachedJoyoAnalytics: JoyoAnalyticsData | null = null;

export function getJoyoAnalytics(): JoyoAnalyticsData {
  if (cachedJoyoAnalytics) return cachedJoyoAnalytics;

  const exactKanjiRe = /[\u4e00-\u9faf\u3400-\u4dbf]/;
  const frontKanjiSet = new Set<string>();
  const targetKanjiSet = new Set<string>();
  const activeCardIdsByKanji = new Map<string, string[]>();

  for (const lvl of ALL_LEVELS) {
    for (const card of getFlashcardsByLevel(lvl)) {
      const cardKanjis = new Set<string>();
      for (const ch of Array.from(card.displayTerm)) {
        if (exactKanjiRe.test(ch)) {
          frontKanjiSet.add(ch);
          cardKanjis.add(ch);
        }
      }
      for (const s of card.sentences) {
        if (!s.targetWord) continue;
        for (const ch of Array.from(s.targetWord)) {
          if (exactKanjiRe.test(ch)) {
            targetKanjiSet.add(ch);
            cardKanjis.add(ch);
          }
        }
      }
      for (const ch of cardKanjis) {
        const list = activeCardIdsByKanji.get(ch) ?? [];
        if (!list.includes(card.id)) list.push(card.id);
        activeCardIdsByKanji.set(ch, list);
      }
    }
  }

  const rawWordsByKanji = new Map<string, JoyoKanjiWordRef[]>();
  const seenRawWordByKanji = new Map<string, Set<string>>();
  for (const v of [...WK_BUNPRO_VOCAB, ...BUNPRO_EXTRA_VOCAB, ...JOYO_VOCAB]) {
    const levelLabel = v.wk ? getLevelLabel(v.wk) : v.bv > 0 ? `Bunpro N${v.bv}` : 'Common';
    for (const ch of Array.from(v.w)) {
      if (!exactKanjiRe.test(ch)) continue;
      let seen = seenRawWordByKanji.get(ch);
      if (!seen) {
        seen = new Set<string>();
        seenRawWordByKanji.set(ch, seen);
      }
      const key = `${v.w}・${v.r}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = rawWordsByKanji.get(ch) ?? [];
      list.push({
        w: v.w,
        r: katakanaToHiragana(v.r),
        g: v.g,
        levelLabel,
      });
      rawWordsByKanji.set(ch, list);
    }
  }

  const yojiWordsByKanji = new Map<string, { w: string; r: string; g: string }[]>();
  const seenYojiByKanji = new Map<string, Set<string>>();
  for (const y of YOJI_VOCAB) {
    for (const ch of Array.from(y.w)) {
      if (!exactKanjiRe.test(ch)) continue;
      let seen = seenYojiByKanji.get(ch);
      if (!seen) {
        seen = new Set<string>();
        seenYojiByKanji.set(ch, seen);
      }
      if (seen.has(y.w)) continue;
      seen.add(y.w);
      const list = yojiWordsByKanji.get(ch) ?? [];
      list.push({ w: y.w, r: katakanaToHiragana(y.r), g: y.g });
      yojiWordsByKanji.set(ch, list);
    }
  }

  const GRADE_ORDER = [
    { key: '1', grade: 1, label: 'Grade 1 (Kyōiku)' },
    { key: '2', grade: 2, label: 'Grade 2 (Kyōiku)' },
    { key: '3', grade: 3, label: 'Grade 3 (Kyōiku)' },
    { key: '4', grade: 4, label: 'Grade 4 (Kyōiku)' },
    { key: '5', grade: 5, label: 'Grade 5 (Kyōiku)' },
    { key: '6', grade: 6, label: 'Grade 6 (Kyōiku)' },
    { key: '8', grade: 8, label: 'Secondary Jōyō' },
  ];

  const gradeStats = new Map<
    string,
    {
      total: number;
      covered: number;
      missing: number;
      rawVocab: number;
      yojiOnly: number;
      notInVocab: number;
    }
  >();
  for (const g of GRADE_ORDER) {
    gradeStats.set(g.key, {
      total: 0,
      covered: 0,
      missing: 0,
      rawVocab: 0,
      yojiOnly: 0,
      notInVocab: 0,
    });
  }

  const allJoyoItems: JoyoKanjiItem[] = [];
  const missingItems: JoyoKanjiItem[] = [];
  const coveredItems: JoyoKanjiItem[] = [];

  let coveredFrontOnlyCount = 0;
  let rawVocabOnly = 0;
  let yojiOnly = 0;
  let notInVocab = 0;
  let hasWkLevel = 0;
  let jlptN1 = 0;
  let jlptNone = 0;

  for (const entry of Object.values(JOYO_KANJI_MAP)) {
    const ch = entry.c;
    const formsToCheck = [ch, ...(JOYO_VARIANT_EQUIVALENTS[ch] ?? [])];
    const inCardFronts = formsToCheck.some((f) => frontKanjiSet.has(f));
    const inVocabTargets = formsToCheck.some((f) => targetKanjiSet.has(f));
    const isCovered = inCardFronts || inVocabTargets;
    if (inCardFronts) coveredFrontOnlyCount++;

    const rawWords = formsToCheck.flatMap((f) => rawWordsByKanji.get(f) ?? []);
    const yojiWords = formsToCheck.flatMap((f) => yojiWordsByKanji.get(f) ?? []);

    let status: JoyoKanjiStatus;
    if (isCovered) {
      status = 'active';
    } else if (rawWords.length > 0) {
      status = 'raw_vocab_only';
    } else if (yojiWords.length > 0) {
      status = 'yoji_only';
    } else {
      status = 'not_in_vocab';
    }

    const activeCardIds = Array.from(
      new Set(formsToCheck.flatMap((f) => activeCardIdsByKanji.get(f) ?? []))
    );
    const inDictionary = formsToCheck.some((f) => getDictionaryKanjiDetail(f) !== null);

    const item: JoyoKanjiItem = {
      kanji: ch,
      grade: entry.g,
      gradeLabel: getJoyoGradeLabel(entry.g),
      isKyoiku: entry.g >= 1 && entry.g <= 6,
      jlpt: entry.j,
      freq: entry.f,
      strokes: entry.s,
      wkKanjiLevel: entry.wk,
      onReadings: entry.on,
      kunReadings: entry.kun,
      meanings: entry.m,
      status,
      inCardFronts,
      inVocabTargets,
      activeCardCount: activeCardIds.length,
      activeCardIds,
      inDictionary,
      sampleRawWords: rawWords.slice(0, 6),
      sampleYojiWords: yojiWords.slice(0, 6),
    };

    allJoyoItems.push(item);

    const gRow = gradeStats.get(String(entry.g));
    if (gRow) {
      gRow.total++;
      if (isCovered) {
        gRow.covered++;
      } else {
        gRow.missing++;
        if (status === 'raw_vocab_only') gRow.rawVocab++;
        else if (status === 'yoji_only') gRow.yojiOnly++;
        else gRow.notInVocab++;
      }
    }

    if (isCovered) {
      coveredItems.push(item);
    } else {
      missingItems.push(item);
      if (status === 'raw_vocab_only') rawVocabOnly++;
      else if (status === 'yoji_only') yojiOnly++;
      else notInVocab++;
      if (entry.wk && entry.wk > 0) hasWkLevel++;
      if (entry.j === 1) jlptN1++;
      else if (entry.j === null) jlptNone++;
    }
  }

  const sortByFreqThenGrade = (a: JoyoKanjiItem, b: JoyoKanjiItem) => {
    const fA = a.freq ?? Number.MAX_SAFE_INTEGER;
    const fB = b.freq ?? Number.MAX_SAFE_INTEGER;
    if (fA !== fB) return fA - fB;
    if (a.grade !== b.grade) return a.grade - b.grade;
    if (a.strokes !== b.strokes) return a.strokes - b.strokes;
    return a.kanji.localeCompare(b.kanji, 'ja');
  };

  allJoyoItems.sort(sortByFreqThenGrade);
  missingItems.sort(sortByFreqThenGrade);
  coveredItems.sort(sortByFreqThenGrade);

  const nonJoyoActiveItems: JoyoNonJoyoItem[] = [];
  for (const [ch, cardIds] of activeCardIdsByKanji.entries()) {
    if (JOYO_KANJI_MAP[ch]) continue;
    const kInfo = WK_KANJI[ch];
    nonJoyoActiveItems.push({
      kanji: ch,
      activeCardCount: cardIds.length,
      activeCardIds: cardIds,
      wkKanjiLevel: kInfo?.wk ?? 0,
      onReadings: kInfo?.on ?? [],
      kunReadings: kInfo?.kun ?? [],
      meanings: kInfo?.m ?? [],
      inDictionary: getDictionaryKanjiDetail(ch) !== null,
    });
  }
  nonJoyoActiveItems.sort((a, b) => {
    const wkA = a.wkKanjiLevel > 0 ? a.wkKanjiLevel : 999;
    const wkB = b.wkKanjiLevel > 0 ? b.wkKanjiLevel : 999;
    if (wkA !== wkB) return wkA - wkB;
    if (b.activeCardCount !== a.activeCardCount) return b.activeCardCount - a.activeCardCount;
    return a.kanji.localeCompare(b.kanji, 'ja');
  });

  const kyoikuGrades = ['1', '2', '3', '4', '5', '6'];
  let kyoikuTotal = 0;
  let kyoikuCovered = 0;
  let kyoikuMissing = 0;
  for (const k of kyoikuGrades) {
    const row = gradeStats.get(k)!;
    kyoikuTotal += row.total;
    kyoikuCovered += row.covered;
    kyoikuMissing += row.missing;
  }

  const secRow = gradeStats.get('8')!;
  const secondaryTotal = secRow.total;
  const secondaryCovered = secRow.covered;
  const secondaryMissing = secRow.missing;

  const gradeBreakdown: JoyoGradeSummary[] = GRADE_ORDER.map((g) => {
    const row = gradeStats.get(g.key)!;
    return {
      gradeKey: g.key,
      label: g.label,
      totalCount: row.total,
      coveredCount: row.covered,
      missingCount: row.missing,
      coveragePct: row.total > 0 ? (row.covered / row.total) * 100 : 0,
      rawVocabMissing: row.rawVocab,
      yojiOnlyMissing: row.yojiOnly,
      notInVocabMissing: row.notInVocab,
    };
  });

  const totalJoyo = allJoyoItems.length;
  const coveredCount = coveredItems.length;
  const missingCount = missingItems.length;

  cachedJoyoAnalytics = {
    totalJoyo,
    coveredCount,
    coveredFrontOnlyCount,
    missingCount,
    coveragePct: totalJoyo > 0 ? (coveredCount / totalJoyo) * 100 : 0,
    kyoikuTotal,
    kyoikuCovered,
    kyoikuMissing,
    secondaryTotal,
    secondaryCovered,
    secondaryMissing,
    missingBreakdown: {
      rawVocabOnly,
      yojiOnly,
      notInVocab,
      hasWkLevel,
      jlptN1,
      jlptNone,
    },
    nonJoyoActiveCount: nonJoyoActiveItems.length,
    gradeBreakdown,
    allJoyoItems,
    missingItems,
    coveredItems,
    nonJoyoActiveItems,
  };

  return cachedJoyoAnalytics;
}

export type ReadingCoverageStatus = 'active' | 'rare_removed' | 'not_covered';
export type KanjiReadingCompleteness = 'full' | 'partial' | 'none';

export interface KanjiReadingCoverageEntry {
  stem: string;
  type: 'on' | 'kun';
  rawNotations: string[];
  status: ReadingCoverageStatus;
  cardId: string | null;
  levelLabel: string | null;
  rawVocabCount: number;
}

export interface KanjiReadingCoverageItem {
  kanji: string;
  source: 'wk' | 'bunpro' | 'joyo';
  tierKey: string;
  wkLevel: number;
  sourceLabel: string;
  meanings: string[];
  onTotal: number;
  onActive: number;
  kunTotal: number;
  kunActive: number;
  totalReadings: number;
  activeReadings: number;
  rareReadings: number;
  missingReadings: number;
  coveragePct: number;
  completeness: KanjiReadingCompleteness;
  hasUncoveredInRawVocab: boolean;
  hasIrregularActiveCard: boolean;
  inDictionary: boolean;
  readings: KanjiReadingCoverageEntry[];
}

export interface FlattenedMissingReadingItem {
  key: string;
  kanji: string;
  source: 'wk' | 'bunpro' | 'joyo';
  tierKey: string;
  sourceLabel: string;
  wkLevel: number;
  stem: string;
  type: 'on' | 'kun';
  rawNotations: string[];
  status: 'rare_removed' | 'not_covered';
  rawVocabCount: number;
  kanjiMeanings: string[];
  inDictionary: boolean;
}

export interface ReadingCoverageTierSummary {
  key: string;
  label: string;
  kanjiCount: number;
  fullKanjiCount: number;
  partialKanjiCount: number;
  zeroKanjiCount: number;
  totalReadings: number;
  activeReadings: number;
  rareReadings: number;
  missingReadings: number;
  onTotal: number;
  onActive: number;
  kunTotal: number;
  kunActive: number;
  coveragePct: number;
}

export interface ReadingCoverageAnalyticsData {
  totalKanji: number;
  wkKanjiCount: number;
  bunproKanjiCount: number;
  joyoKanjiCount: number;
  fullCoveredKanji: number;
  partialCoveredKanji: number;
  zeroRegularReadingKanji: number;
  totalReadings: number;
  activeReadings: number;
  rareStagedReadings: number;
  missingReadings: number;
  uncoveredWithRawVocab: number;
  coveragePct: number;
  onTotal: number;
  onActive: number;
  onCoveragePct: number;
  kunTotal: number;
  kunActive: number;
  kunCoveragePct: number;
  tierBreakdown: ReadingCoverageTierSummary[];
  kanjiItems: KanjiReadingCoverageItem[];
  missingReadingItems: FlattenedMissingReadingItem[];
}

function getReadingTierKey(wkLevel: number, isJoyoOnly: boolean): string {
  if (wkLevel >= 1 && wkLevel <= 10) return 'wk_1_10';
  if (wkLevel >= 11 && wkLevel <= 20) return 'wk_11_20';
  if (wkLevel >= 21 && wkLevel <= 30) return 'wk_21_30';
  if (wkLevel >= 31 && wkLevel <= 40) return 'wk_31_40';
  if (wkLevel >= 41 && wkLevel <= 50) return 'wk_41_50';
  if (wkLevel >= 51 && wkLevel <= 60) return 'wk_51_60';
  return isJoyoOnly ? 'joyo' : 'bunpro';
}

let cachedReadingCoverageAnalytics: ReadingCoverageAnalyticsData | null = null;

export function getReadingCoverageAnalytics(): ReadingCoverageAnalyticsData {
  if (cachedReadingCoverageAnalytics) return cachedReadingCoverageAnalytics;

  const exactKanjiRe = /[\u4e00-\u9faf\u3400-\u4dbf]/;
  const exc = getExceptionsAnalytics();

  // Map (kanji -> readingStem -> { cardId, levelLabel }) for all active cards + merged pairs
  const activeMap = new Map<string, Map<string, { cardId: string; levelLabel: string }>>();
  const irregularKanjiSet = new Set<string>();
  const activeKanjiSet = new Set<string>();

  const registerActive = (kanji: string, reading: string, cardId: string, levelLabel: string) => {
    let rMap = activeMap.get(kanji);
    if (!rMap) {
      rMap = new Map();
      activeMap.set(kanji, rMap);
    }
    if (!rMap.has(reading)) {
      rMap.set(reading, { cardId, levelLabel });
    }
  };

  for (const lvl of ALL_LEVELS) {
    const lvlLabel = getLevelLabel(lvl);
    for (const card of getFlashcardsByLevel(lvl)) {
      const kanjis = Array.from(card.displayTerm).filter((ch) => exactKanjiRe.test(ch));
      for (const ch of kanjis) activeKanjiSet.add(ch);
      if (card.isIrregular) {
        for (const ch of kanjis) irregularKanjiSet.add(ch);
      } else if (kanjis.length === 1) {
        registerActive(kanjis[0], katakanaToHiragana(card.displayReading), card.id, lvlLabel);
      }
    }
  }

  for (const pair of exc.mergedPairs) {
    const pairLevelLabel = getLevelLabel(pair.wkLevel);
    for (const rid of pair.replacedCardIds) {
      const [ch, r] = rid.split('・');
      if (ch && r) {
        activeKanjiSet.add(ch);
        registerActive(ch, katakanaToHiragana(r), pair.id, pairLevelLabel);
      }
    }
  }

  // Map rare readings staged in Exceptions backlog
  const rareRemovedMap = new Map<string, Map<string, { cardId: string; levelLabel: string }>>();
  for (const item of exc.rareReadings) {
    if (item.status !== 'removed' || item.kanjis.length !== 1) continue;
    const ch = item.kanjis[0];
    const r = katakanaToHiragana(item.displayReading);
    let rMap = rareRemovedMap.get(ch);
    if (!rMap) {
      rMap = new Map();
      rareRemovedMap.set(ch, rMap);
    }
    if (!rMap.has(r)) {
      rMap.set(r, { cardId: item.id, levelLabel: item.levelLabel });
    }
  }

  // Determine best display tier & pre-matched kanji readings from dictionary index
  const dictIdx = buildDictionaryIndex();
  const rawVocabReadingCount = new Map<string, Map<string, number>>();
  const targetKanjis = new Set<string>();

  for (const entry of Object.values(WK_KANJI)) {
    if (entry.wk > 0) targetKanjis.add(entry.c);
  }
  for (const ch of activeKanjiSet) {
    targetKanjis.add(ch);
  }
  for (const v of [...WK_BUNPRO_VOCAB, ...BUNPRO_EXTRA_VOCAB]) {
    for (const ch of Array.from(v.w)) {
      if (exactKanjiRe.test(ch)) targetKanjis.add(ch);
    }
  }
  for (const word of dictIdx.allWords) {
    for (const m of word.kanjiReadings) {
      if (!m.kanji || !m.reading) continue;
      let mMap = rawVocabReadingCount.get(m.kanji);
      if (!mMap) {
        mMap = new Map();
        rawVocabReadingCount.set(m.kanji, mMap);
      }
      const normReading = katakanaToHiragana(m.reading);
      mMap.set(normReading, (mMap.get(normReading) ?? 0) + 1);
    }
  }

  const TIER_DEFS = [
    { key: 'wk_1_10', label: 'WaniKani 1–10' },
    { key: 'wk_11_20', label: 'WaniKani 11–20' },
    { key: 'wk_21_30', label: 'WaniKani 21–30' },
    { key: 'wk_31_40', label: 'WaniKani 31–40' },
    { key: 'wk_41_50', label: 'WaniKani 41–50' },
    { key: 'wk_51_60', label: 'WaniKani 51–60' },
    { key: 'bunpro', label: 'Bunpro / Extra (Non-WK)' },
    { key: 'joyo', label: 'Jōyō Section (Non-WK)' },
  ];

  const tierMap = new Map<string, ReadingCoverageTierSummary>();
  for (const t of TIER_DEFS) {
    tierMap.set(t.key, {
      key: t.key,
      label: t.label,
      kanjiCount: 0,
      fullKanjiCount: 0,
      partialKanjiCount: 0,
      zeroKanjiCount: 0,
      totalReadings: 0,
      activeReadings: 0,
      rareReadings: 0,
      missingReadings: 0,
      onTotal: 0,
      onActive: 0,
      kunTotal: 0,
      kunActive: 0,
      coveragePct: 0,
    });
  }

  const kanjiItems: KanjiReadingCoverageItem[] = [];
  const missingReadingItems: FlattenedMissingReadingItem[] = [];

  let wkKanjiCount = 0;
  let bunproKanjiCount = 0;
  let joyoKanjiCount = 0;
  let fullCoveredKanji = 0;
  let partialCoveredKanji = 0;
  let zeroRegularReadingKanji = 0;
  let totalReadings = 0;
  let activeReadings = 0;
  let rareStagedReadings = 0;
  let missingReadings = 0;
  let uncoveredWithRawVocab = 0;
  let onTotal = 0;
  let onActive = 0;
  let kunTotal = 0;
  let kunActive = 0;

  for (const ch of targetKanjis) {
    const kEntry = WK_KANJI[ch];
    if (!kEntry) continue;

    const wkLevel = kEntry.wk || 0;
    const isWk = wkLevel > 0;
    const detail = dictIdx.kanjiDetailMap.get(ch);
    const isJoyoOnly = !isWk && detail?.summary.firstLevel === 'joyo';
    if (isWk) wkKanjiCount++;
    else if (isJoyoOnly) joyoKanjiCount++;
    else bunproKanjiCount++;

    const tierKey = getReadingTierKey(wkLevel, isJoyoOnly);
    const sourceLabel = isWk
      ? `WK ${wkLevel}`
      : detail?.summary.firstLevelLabel || 'Bunpro / Extra';
    const source: 'wk' | 'bunpro' | 'joyo' = isWk ? 'wk' : isJoyoOnly ? 'joyo' : 'bunpro';
    const inDictionary = Boolean(detail);

    // Deduplicate KANJIDIC2 on/kun stems cleanly (excluding nanori, folding rendaku & sokuon variants)
    const unvoicedKunStems = new Set<string>(
      kEntry.kun
        .filter((r) => !r.startsWith('-') && !PURE_RENDAKU_NON_HYPHEN.has(`${ch}:${katakanaToHiragana(r)}`))
        .map(cleanReadingStem)
        .filter(Boolean)
    );
    const onStemSet = new Set<string>(kEntry.on.map(cleanReadingStem).filter(Boolean));

    const grouped = new Map<string, { type: 'on' | 'kun'; stem: string; raws: string[] }>();

    for (const raw of kEntry.on) {
      let stem = cleanReadingStem(raw);
      if (!stem) continue;
      if (stem.endsWith('っ') && onStemSet.has(`${stem.slice(0, -1)}う`)) {
        stem = `${stem.slice(0, -1)}う`;
      }
      const key = `on:${stem}`;
      const existing = grouped.get(key);
      if (existing) {
        if (!existing.raws.includes(raw)) existing.raws.push(raw);
      } else {
        grouped.set(key, { type: 'on', stem, raws: [raw] });
      }
    }

    for (const raw of kEntry.kun) {
      const hira = katakanaToHiragana(raw);
      let stem = cleanReadingStem(raw);
      if (!stem) continue;
      if (
        (raw.startsWith('-') || PURE_RENDAKU_NON_HYPHEN.has(`${ch}:${hira}`)) &&
        REV_VOICED_FIRST[stem[0]]
      ) {
        const uv = REV_VOICED_FIRST[stem[0]]
          .map((u) => u + stem.slice(1))
          .find((candidate) => unvoicedKunStems.has(candidate));
        if (uv) stem = uv;
      }
      if (hira.endsWith('.つ') && stem.endsWith('っ') && unvoicedKunStems.has(stem.slice(0, -1))) {
        stem = stem.slice(0, -1);
      }
      const key = `kun:${stem}`;
      const existing = grouped.get(key);
      if (existing) {
        if (!existing.raws.includes(raw)) existing.raws.push(raw);
      } else {
        grouped.set(key, { type: 'kun', stem, raws: [raw] });
      }
    }

    const actForKanji = activeMap.get(ch);
    const rareForKanji = rareRemovedMap.get(ch);
    const rawCountForKanji = rawVocabReadingCount.get(ch);

    const readings: KanjiReadingCoverageEntry[] = [];
    let kOnTotal = 0;
    let kOnActive = 0;
    let kKunTotal = 0;
    let kKunActive = 0;
    let kRare = 0;
    let kMissing = 0;
    let hasUncoveredInRawVocab = false;

    for (const g of grouped.values()) {
      const actInfo = actForKanji?.get(g.stem);
      const rareInfo = !actInfo ? rareForKanji?.get(g.stem) : undefined;
      const status: ReadingCoverageStatus = actInfo
        ? 'active'
        : rareInfo
          ? 'rare_removed'
          : 'not_covered';
      const rawVocabCount = rawCountForKanji?.get(g.stem) ?? 0;

      if (g.type === 'on') {
        kOnTotal++;
        if (status === 'active') kOnActive++;
      } else {
        kKunTotal++;
        if (status === 'active') kKunActive++;
      }

      if (status === 'rare_removed') kRare++;
      else if (status === 'not_covered') kMissing++;

      if (status !== 'active' && rawVocabCount > 0) {
        hasUncoveredInRawVocab = true;
        uncoveredWithRawVocab++;
      }

      readings.push({
        stem: g.stem,
        type: g.type,
        rawNotations: g.raws,
        status,
        cardId: actInfo?.cardId ?? rareInfo?.cardId ?? null,
        levelLabel: actInfo?.levelLabel ?? rareInfo?.levelLabel ?? null,
        rawVocabCount,
      });

      if (status !== 'active') {
        missingReadingItems.push({
          key: `${ch}:${g.type}:${g.stem}`,
          kanji: ch,
          source,
          tierKey,
          sourceLabel,
          wkLevel,
          stem: g.stem,
          type: g.type,
          rawNotations: g.raws,
          status,
          rawVocabCount,
          kanjiMeanings: kEntry.m,
          inDictionary,
        });
      }
    }

    const kTotal = kOnTotal + kKunTotal;
    const kActive = kOnActive + kKunActive;
    const coveragePct = kTotal > 0 ? (kActive / kTotal) * 100 : 100;
    const completeness: KanjiReadingCompleteness =
      kActive >= kTotal ? 'full' : kActive > 0 ? 'partial' : 'none';

    if (completeness === 'full') fullCoveredKanji++;
    else if (completeness === 'partial') partialCoveredKanji++;
    else zeroRegularReadingKanji++;

    totalReadings += kTotal;
    activeReadings += kActive;
    rareStagedReadings += kRare;
    missingReadings += kMissing;
    onTotal += kOnTotal;
    onActive += kOnActive;
    kunTotal += kKunTotal;
    kunActive += kKunActive;

    const tRow = tierMap.get(tierKey);
    if (tRow) {
      tRow.kanjiCount++;
      if (completeness === 'full') tRow.fullKanjiCount++;
      else if (completeness === 'partial') tRow.partialKanjiCount++;
      else tRow.zeroKanjiCount++;
      tRow.totalReadings += kTotal;
      tRow.activeReadings += kActive;
      tRow.rareReadings += kRare;
      tRow.missingReadings += kMissing;
      tRow.onTotal += kOnTotal;
      tRow.onActive += kOnActive;
      tRow.kunTotal += kKunTotal;
      tRow.kunActive += kKunActive;
    }

    kanjiItems.push({
      kanji: ch,
      source,
      tierKey,
      wkLevel,
      sourceLabel,
      meanings: kEntry.m,
      onTotal: kOnTotal,
      onActive: kOnActive,
      kunTotal: kKunTotal,
      kunActive: kKunActive,
      totalReadings: kTotal,
      activeReadings: kActive,
      rareReadings: kRare,
      missingReadings: kMissing,
      coveragePct,
      completeness,
      hasUncoveredInRawVocab,
      hasIrregularActiveCard: irregularKanjiSet.has(ch),
      inDictionary,
      readings,
    });
  }

  for (const tRow of tierMap.values()) {
    tRow.coveragePct =
      tRow.totalReadings > 0 ? (tRow.activeReadings / tRow.totalReadings) * 100 : 100;
  }

  kanjiItems.sort((a, b) => {
    const wkA = a.wkLevel > 0 ? a.wkLevel : 999;
    const wkB = b.wkLevel > 0 ? b.wkLevel : 999;
    if (wkA !== wkB) return wkA - wkB;
    return a.kanji.localeCompare(b.kanji, 'ja');
  });

  missingReadingItems.sort((a, b) => {
    if (b.rawVocabCount !== a.rawVocabCount) return b.rawVocabCount - a.rawVocabCount;
    const wkA = a.wkLevel > 0 ? a.wkLevel : 999;
    const wkB = b.wkLevel > 0 ? b.wkLevel : 999;
    if (wkA !== wkB) return wkA - wkB;
    return a.kanji.localeCompare(b.kanji, 'ja');
  });

  cachedReadingCoverageAnalytics = {
    totalKanji: kanjiItems.length,
    wkKanjiCount,
    bunproKanjiCount,
    joyoKanjiCount,
    fullCoveredKanji,
    partialCoveredKanji,
    zeroRegularReadingKanji,
    totalReadings,
    activeReadings,
    rareStagedReadings,
    missingReadings,
    uncoveredWithRawVocab,
    coveragePct: totalReadings > 0 ? (activeReadings / totalReadings) * 100 : 100,
    onTotal,
    onActive,
    onCoveragePct: onTotal > 0 ? (onActive / onTotal) * 100 : 100,
    kunTotal,
    kunActive,
    kunCoveragePct: kunTotal > 0 ? (kunActive / kunTotal) * 100 : 100,
    tierBreakdown: TIER_DEFS.map((t) => tierMap.get(t.key)!),
    kanjiItems,
    missingReadingItems,
  };

  return cachedReadingCoverageAnalytics;
}



