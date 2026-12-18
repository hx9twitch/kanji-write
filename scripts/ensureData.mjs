import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'src/data');

const DATASET_VERSION = '16';
const VERSION_FILE = path.join(DATA_DIR, '.dataset-version');

const REQUIRED_FILES = [
  'wkKanji.json',
  'wkBunproVocab.json',
  'bunproExtraVocab.json',
  'yojiVocab.json',
  'joyoVocab.json',
  'tatoebaPool.json',
  'yojiTatoebaPool.json',
  'nadeshikoPool.json',
  'immersionKitPool.json',
  'wiktionaryPool.json',
  'tedPool.json',
  'kfttPool.json',
  'wikiPlacePool.json',
  'kanjivgStrokes.json',
];

function allDatasetsReady() {
  if (!fs.existsSync(VERSION_FILE)) return false;
  if (fs.readFileSync(VERSION_FILE, 'utf8').trim() !== DATASET_VERSION) return false;
  for (const name of REQUIRED_FILES) {
    const p = path.join(DATA_DIR, name);
    if (!fs.existsSync(p)) return false;
    if (fs.statSync(p).size < 2) return false;
  }
  return true;
}

function katakanaToHiragana(input) {
  return input.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

const KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/;
function hasKanji(str) {
  return KANJI_REGEX.test(str);
}

async function fetchBuffer(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'kotonoha-flashcards-setup' },
    signal: AbortSignal.timeout(240000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function fetchJson(url) {
  const buf = await fetchBuffer(url);
  return JSON.parse(buf.toString('utf8'));
}

async function fetchText(url) {
  const buf = await fetchBuffer(url);
  return buf.toString('utf8');
}

function extractTarGzFirstJson(gzBuf) {
  const tar = zlib.gunzipSync(gzBuf);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const sizeStr = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = sizeStr ? parseInt(sizeStr, 8) : 0;
    const typeFlag = String.fromCharCode(header[156]);
    offset += 512;

    if ((typeFlag === '0' || typeFlag === '\0') && nameRaw.endsWith('.json') && size > 0) {
      return tar.subarray(offset, offset + size).toString('utf8');
    }
    offset += Math.ceil(size / 512) * 512;
  }
  throw new Error('No .json entry found inside tar.gz archive');
}

function extractZipSvgMap(zipBuf, neededHexCodes) {
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: EOCD not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const out = new Map();

  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(cdOffset + 10);
    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cdOffset + 42);
    const fileName = zipBuf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!fileName.startsWith('kanji/') || !fileName.endsWith('.svg')) continue;
    const hexCode = fileName.slice(6, -4);
    if (!neededHexCodes.has(hexCode)) continue;

    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);

    const raw = method === 0 ? compData : method === 8 ? zlib.inflateRawSync(compData) : null;
    if (raw) {
      out.set(hexCode, raw.toString('utf8'));
    }
  }

  return out;
}

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function extractPosAndGloss(jmdictWord) {
  if (!jmdictWord || !jmdictWord.sense || jmdictWord.sense.length === 0) {
    return { pos: 'n', g: '' };
  }
  const s0 = jmdictWord.sense[0];
  const pos = (s0.partOfSpeech && s0.partOfSpeech[0]) || 'n';
  const g = (s0.gloss || []).map((x) => x.text).slice(0, 3).join(', ');
  return { pos, g };
}

function furiganaPartsToMarkup(parts) {
  let out = '';
  for (const p of parts) {
    if (p.rt) {
      out += `[${p.ruby}|${p.rt}]`;
    } else {
      out += p.ruby;
    }
  }
  return out;
}

function annotateSentence(sentence, surface, surfaceMarkup, furiganaByText, extraFuriganaByText = null) {
  // Build token markup across sentence using longest greedy match against JmdictFurigana (+ optional local ruby)
  const chars = Array.from(sentence);
  const surfaceCharsLen = surface ? Array.from(surface).length : 0;
  let out = '';
  let i = 0;
  while (i < chars.length) {
    if (
      surface &&
      surfaceMarkup &&
      chars.slice(i, i + surfaceCharsLen).join('') === surface
    ) {
      out += surfaceMarkup;
      i += surfaceCharsLen;
      continue;
    }
    const ch = chars[i];
    if (!hasKanji(ch)) {
      out += ch;
      i++;
      continue;
    }
    let matched = false;
    const maxLen = Math.min(8, chars.length - i);
    for (let len = maxLen; len >= 1; len--) {
      const sub = chars.slice(i, i + len).join('');
      const fMarkup = (extraFuriganaByText && extraFuriganaByText.get(sub)) || furiganaByText.get(sub);
      if (fMarkup) {
        out += fMarkup;
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += ch;
      i++;
    }
  }
  return out;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'one', 'two',
  'someone', 'something', 'used', 'very', 'more', 'most', 'not', 'have', 'has',
]);

function extractAlphaWords(text) {
  return (text || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .map((w) => w.replace(/ies$/, 'y').replace(/s$/, ''))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function glossOverlap(csvMeanings, jmWord) {
  const csvWords = extractAlphaWords(csvMeanings);
  if (csvWords.length === 0) return true;
  const jmText = (jmWord.sense || [])
    .flatMap((s) => (s.gloss || []).map((g) => g.text))
    .join(' ');
  const jmSet = new Set(extractAlphaWords(jmText));
  if (jmSet.size === 0) return true;
  return csvWords.some((w) => jmSet.has(w));
}

function normalizeJlptPair(rawExpr, rawReading) {
  let w = (rawExpr || '').trim();
  let r = katakanaToHiragana((rawReading || '').trim());
  if (!w || !r) return null;
  if (/[〜～()（）\s・]/.test(w)) return null;
  if (w.endsWith('する') && r.endsWith('する') && hasKanji(w.slice(0, -2))) {
    w = w.slice(0, -2);
    r = r.slice(0, -2);
  } else if (!w.endsWith('する') && !w.endsWith('る') && r.endsWith('する')) {
    r = r.slice(0, -2);
  }
  if (!w || !r) return null;
  return { w, r };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const GODAN_ROWS = {
  う: '[わいうえおっ]',
  く: '[かきくけこい]',
  ぐ: '[がぎぐげごい]',
  す: '[さしすせそ]',
  つ: '[たちつてとっ]',
  ぬ: '[なにぬねのん]',
  ぶ: '[ばびぶべぼん]',
  む: '[まみむめもん]',
  る: '[らりるれろっ]',
};

const ICHIDAN_BEFORE_RU = new Set([
  'え', 'け', 'せ', 'て', 'ね', 'へ', 'め', 'れ', 'げ', 'ぜ', 'で', 'べ', 'ぺ',
  'い', 'き', 'し', 'ち', 'に', 'ひ', 'み', 'り', 'ぎ', 'じ', 'ぢ', 'び', 'ぴ',
]);

function findConjugatedSurface(word, reading, sentence) {
  if (!word || !sentence) return null;
  if (sentence.includes(word)) return word;
  const chars = Array.from(word);
  if (chars.length < 2) return null;
  const last = chars[chars.length - 1];
  const prev = chars[chars.length - 2];

  if (word === '来る' || word === 'くる') {
    const kPat = word === '来る'
      ? /来(?:る|て|た|たり|たら|ない|なかっ(?:た)?|ます|まし(?:た)?|ません|られ(?:る|た)?|させ(?:る|た)?|よう|い)?/
      : /(?:くる|き(?:て|た|たり|たら|ます|まし(?:た)?|ません)|こ(?:ない|なかっ(?:た)?|られ(?:る|た)?|させ(?:る|た)?|よう))/;
    const m = kPat.exec(sentence);
    return m ? m[0] : null;
  }

  if (last === 'い' && (KANJI_REGEX.test(prev) || (!KANJI_REGEX.test(word) && chars.length >= 3))) {
    const stem = escapeRegExp(chars.slice(0, -1).join(''));
    const m = new RegExp(`${stem}(?:い|く(?:て|ない|なかっ(?:た)?)?|かっ(?:た|たら)|けれ(?:ば)?|そう|さ)`).exec(sentence);
    return m ? m[0] : null;
  }

  if (last === 'る' && ICHIDAN_BEFORE_RU.has(prev)) {
    const stem = escapeRegExp(chars.slice(0, -1).join(''));
    const m = new RegExp(`${stem}(?:る|て|た|たり|たら|ない|なかっ(?:た)?|ます|まし(?:た)?|ません|られ(?:る|た)?|させ(?:る|た)?|よう|ろ|よ)`).exec(sentence);
    if (m) return m[0];
  }

  if (GODAN_ROWS[last] && (KANJI_REGEX.test(prev) || !KANJI_REGEX.test(word))) {
    const stem = escapeRegExp(chars.slice(0, -1).join(''));
    const m = new RegExp(
      `${stem}${GODAN_ROWS[last]}(?:て|で|た|だ|たり|だり|たら|だら|ない|なかっ(?:た)?|ます|まし(?:た)?|ません|れる|せる|う|よう|ば|ず)?`
    ).exec(sentence);
    if (m) return m[0];
  }

  // Fallback for i-adjectives with 2-char kana ending (e.g. 大人しい -> 大人しく)
  if (last === 'い' && prev === 'し' && chars.length >= 3) {
    const stem = escapeRegExp(chars.slice(0, -1).join(''));
    const m = new RegExp(`${stem}(?:い|く(?:て|ない)?|かっ(?:た|たら)|さ)`).exec(sentence);
    if (m) return m[0];
  }

  return null;
}

function buildStemMarkup(baseWord, baseReading, actualSurface, furiganaByWordReading, furiganaByText) {
  const exact =
    furiganaByWordReading.get(`${actualSurface}・${baseReading}`) ||
    furiganaByText.get(actualSurface);
  if (exact) return exact;
  if (!hasKanji(actualSurface)) return actualSurface;
  if (actualSurface === baseWord && baseReading) {
    return `[${baseWord}|${baseReading}]`;
  }
  const wChars = Array.from(baseWord);
  let lastKanjiIdx = -1;
  for (let i = 0; i < wChars.length; i++) {
    if (KANJI_REGEX.test(wChars[i])) lastKanjiIdx = i;
  }
  if (lastKanjiIdx >= 0) {
    const kanjiPrefix = wChars.slice(0, lastKanjiIdx + 1).join('');
    const okuri = wChars.slice(lastKanjiIdx + 1).join('');
    if (actualSurface.startsWith(kanjiPrefix)) {
      const trailingSurface = actualSurface.slice(kanjiPrefix.length);
      if (baseWord === '来る' && kanjiPrefix === '来') {
        const kiOrKo = /^[てた]|^ます|^まし/.test(trailingSurface)
          ? 'き'
          : /^[なこらさよ]/.test(trailingSurface)
            ? 'こ'
            : 'く';
        return `[来|${kiOrKo}]${trailingSurface}`;
      }
      if (okuri && baseReading.endsWith(okuri) && baseReading.length > okuri.length) {
        const stemReading = baseReading.slice(0, -okuri.length);
        return `[${kanjiPrefix}|${stemReading}]${trailingSurface}`;
      }
    }
  }
  return baseReading ? `[${actualSurface}|${baseReading}]` : actualSurface;
}

// Words almost exclusively written in kana (or greetings/pronouns/adverbs whose kanji is archaic/ateji)
const SKIP_KANA_TO_KANJI = new Set([
  'こんにちは', 'こんばんは', 'おはよう', 'おはようございます', 'ありがとう', 'ありがとうございます',
  'すみません', 'ごめんなさい', 'さようなら', 'はじめまして', 'どうぞよろしく', 'よろしく', 'いただきます',
  'おめでとう', 'ください', 'くださる', 'くれる', 'あげる', 'もらう', 'やる', 'する', 'できる', 'ある', 'いる', 'なる',
  'これ', 'それ', 'あれ', 'どれ', 'この', 'その', 'あの', 'どの', 'ここ', 'そこ', 'あそこ', 'どこ',
  'こちら', 'そちら', 'あちら', 'どちら', 'こっち', 'そっち', 'あっち', 'どっち', 'あなた', 'わたし', 'ぼく',
  'みんな', 'とても', 'たくさん', 'たいへん', 'ちょっと', 'ほんとう', 'また', 'まだ', 'いつも', 'いつもどおり',
  'どう', 'どうして', 'なぜ', 'しかし', 'そして', 'それから', 'それで', 'それでは', 'それに', 'それでも',
  'または', 'もし', 'ぜひ', 'きっと', 'ちっとも', 'ほとんど', 'もちろん', 'ますます', 'なるほど', 'やはり',
  'やっと', 'そろそろ', 'しっかり', 'びっくり', 'だんだん', 'たびたび', 'ちょうど', 'すぐ', 'すぐに', 'たぶん',
  'あまり', 'あんまり', 'いかが', 'いくつ', 'いくら', 'いろいろ', 'ほか', 'よく', 'もう', 'もっと', 'ゆっくり',
  'いい', 'よい', 'よいです', 'まっすぐ', 'つまらない', 'かける', 'かかる', 'つける', 'はく', 'そば', 'たて',
  'おまわりさん', 'おばあさん', 'おじいさん', 'おかげ', 'おかげさまで', 'おっしゃる', 'おいでになる',
  'ごらんになる', 'おさきに', 'おじゃまします', 'おだいじに', 'おまたせしました', 'おやすみ',
  'かしこまりました', 'ごくろうさま', 'いってらっしゃい', 'いつのまにか', 'あいかわらず', 'あたりまえ',
  'いちいち', 'そういえば', 'そのうえ', 'そのほか', 'そのうち', 'そのまま', 'だいいち', 'なにしろ', 'なんとなく',
  'なんとも', 'ひとまず', 'ひとりでに', 'わりあいに', 'とりわけ', 'なんだかんだ', 'ていうか', 'かもしれない',
  'あるいは', 'しばらく', 'ずいぶん', 'ぜひとも', 'すなわち', 'たとえ', 'たま', 'たまに',
  'だめ', 'できるだけ', 'なるべく', 'ひどい', 'ほど', 'ほめる', 'まず', 'もっとも', 'よろしい',
  'いつでも', 'いわゆる', 'おそらく', 'およそ', 'かわいらしい', 'これら', 'しきりに',
  'したがって', 'しばしば', 'ところが', 'なお', 'なぜなら', 'なにも', 'まさに', 'わがまま',
  'すくなくとも', 'やむをえない', 'すまない', 'ばからしい', 'もったいない', 'いろいろと',
  'もうすぐ', 'やはり', 'さっき', 'うんと', 'うん', 'ああ', 'あ', 'ええ', 'はい', 'いいえ',
  'どなた', 'どちらでも', 'どれでも', 'ちゃん', 'どんどん', 'はっきり', 'せっけん',
  'それほど', 'それぞれ', 'どんな', 'あんな', 'そんな', 'こんな',
]);

// Bunpro N5/JLPT level overrides where standard JLPT decks omit or assign a higher level
const BUNPRO_VOCAB_OVERRIDES = [
  ['ご馳走', 'ごちそう', 5, 'n', 'feast, treat'],
  ['ご馳走さま', 'ごちそうさま', 5, 'int', 'thank you for the meal'],
];

const MUST_HAVE_EXTRA = [
  ['川上', 'かわかみ'],
  ['川下', 'かわしも'],
  ['水色', 'みずいろ'],
  ['嘘', 'うそ'],
  ['猫', 'ねこ'],
  ['犬', 'いぬ'],
  ['椅子', 'いす'],
  ['鞄', 'かばん'],
  ['眼鏡', 'めがね'],
  ['鍵', 'かぎ'],
  ['傘', 'かさ'],
  ['靴', 'くつ'],
  ['飴', 'あめ'],
  ['餅', 'もち'],
  ['醤油', 'しょうゆ'],
  ['味噌', 'みそ'],
  ['箸', 'はし'],
  ['鍋', 'なべ'],
  ['棚', 'たな'],
  ['袖', 'そで'],
  ['襟', 'えり'],
  ['紐', 'ひも'],
  ['埃', 'ほこり'],
  ['嵐', 'あらし'],
  ['虹', 'にじ'],
  ['雷', 'かみなり'],
  ['霧', 'きり'],
  ['霜', 'しも'],
  ['滝', 'たき'],
  ['苺', 'いちご'],
  ['葡萄', 'ぶどう'],
  ['檸檬', 'れもん', 'extra_60'],
  ['珈琲', 'コーヒー', 'extra_60'],
  ['挨拶', 'あいさつ'],
  ['喧嘩', 'けんか'],
  ['綺麗', 'きれい'],
  ['丁寧', 'ていねい'],
  ['真面目', 'まじめ'],
  ['退屈', 'たいくつ'],
  ['曖昧', 'あいまい'],
  ['面倒', 'めんどう'],
  ['贅沢', 'ぜいたく'],
  ['羨ましい', 'うらやましい'],
  ['懐かしい', 'なつかしい'],
  ['珍しい', 'めずらしい'],
  ['恥ずかしい', 'はずかしい'],
  ['嬉しい', 'うれしい'],
  ['寂しい', 'さびしい'],
  ['眠い', 'ねむい'],
  ['痒い', 'かゆい'],
  ['眩しい', 'まぶしい'],
  ['涼しい', 'すずしい'],
  ['暖かい', 'あたたかい'],
  ['柔らかい', 'やわらかい'],
  ['賑やか', 'にぎやか'],
  ['静か', 'しずか'],
  ['誰', 'だれ'],
  ['何故', 'なぜ'],
  ['何処', 'どこ'],
  ['何時', 'いつ'],
];

// Curated standalone words and pairs closing missing Jōyō kanji gaps (one most-common reading per entry)
const JOYO_GAP_CURATED = [
  // Multi-missing-Jōyō pairs (each covers 2 missing Jōyō kanji)
  ['瑠璃', 'るり'],
  ['侯爵', 'こうしゃく'],
  ['頓挫', 'とんざ'],
  ['詔勅', 'しょうちょく'],
  // Concrete solo nouns, numerals, and hard-to-match standalone kanji words
  ['柿', 'かき'],
  ['薪', 'まき'],
  ['串', 'くし'],
  ['臼', 'うす'],
  ['翁', 'おきな'],
  ['窯', 'かま'],
  ['蚕', 'かいこ'],
  ['繭', 'まゆ'],
  ['畝', 'うね'],
  ['麺', 'めん'],
  ['斤', 'きん'],
  ['厘', 'りん'],
  ['丙', 'へい'],
  ['壱', 'いち'],
  ['弐', 'に'],
  ['朕', 'ちん'],
  // Standalone compounds and common verbs/adjectives covering remaining Jōyō kanji
  ['怨恨', 'えんこん'],
  ['謁見', 'えっけん'],
  ['曽祖父', 'そうそふ'],
  ['葛藤', 'かっとう'],
  ['近畿', 'きんき'],
  ['薫る', 'かおる'],
  ['逓減', 'ていげん'],
  ['痕跡', 'こんせき'],
  ['捉える', 'とらえる'],
  ['汎用', 'はんよう'],
  ['危惧', 'きぐ'],
  ['嫡子', 'ちゃくし'],
  ['威嚇', 'いかく'],
  ['余韻', 'よいん'],
  ['硝酸', 'しょうさん'],
  ['棺桶', 'かんおけ'],
  ['儒教', 'じゅきょう'],
  ['真摯', 'しんし'],
  ['摩天楼', 'まてんろう'],
  ['堆積', 'たいせき'],
  ['褐色', 'かっしょく'],
  ['駆逐', 'くちく'],
  ['排斥', 'はいせき'],
  ['今宵', 'こよい'],
  ['頒布', 'はんぷ'],
  ['選択肢', 'せんたくし'],
  ['謄写版', 'とうしゃばん'],
  ['後嗣', 'こうし'],
  ['恣意', 'しい'],
  ['抄本', 'しょうほん'],
  ['旺盛', 'おうせい'],
  ['冥福', 'めいふく'],
  ['訃報', 'ふほう'],
  ['畏敬', 'いけい'],
  ['緻密', 'ちみつ'],
  ['乞う', 'こう'],
  ['勾配', 'こうばい'],
  ['鍛冶', 'かじ'],
  ['肥沃', 'ひよく'],
  ['喝采', 'かっさい'],
  ['刹那', 'せつな'],
  ['拉致', 'らち'],
  ['咽喉', 'いんこう'],
  ['勃発', 'ぼっぱつ'],
  ['僧侶', 'そうりょ'],
  ['淫ら', 'みだら'],
  ['右舷', 'うげん'],
  ['梗塞', 'こうそく'],
  ['羞恥心', 'しゅうちしん'],
  ['貪欲', 'どんよく'],
  ['天然痘', 'てんねんとう'],
  ['比喩', 'ひゆ'],
  ['虞美人草', 'ぐびじんそう'],
  ['洞窟', 'どうくつ'],
  ['初詣', 'はつもうで'],
  ['甲状腺', 'こうじょうせん'],
  ['詮索', 'せんさく'],
  ['塑像', 'そぞう'],
  ['毀損', 'きそん'],
  ['戦慄', 'せんりつ'],
  ['楷書', 'かいしょ'],
  ['補填', 'ほてん'],
  ['変貌', 'へんぼう'],
  ['腫瘍', 'しゅよう'],
  ['辛辣', 'しんらつ'],
  ['遵守', 'じゅんしゅ'],
  ['隠蔽', 'いんぺい'],
  ['憧憬', 'どうけい'],
  ['失踪', 'しっそう'],
  ['骸骨', 'がいこつ'],
  ['開墾', 'かいこん'],
  ['覚醒', 'かくせい'],
  ['俳諧', 'はいかい'],
  ['禁錮', 'きんこ'],
  ['御璽', 'ぎょじ'],
];

// Proper place-name and encyclopedic Jōyō vocabulary entries mapped to Japanese Wikipedia page title(s)
const PLACE_WIKI_PAGES = [
  ['千葉', ['千葉県', '千葉市']],
  ['広島', ['広島県', '広島市']],
  ['東京都', ['東京都']],
  ['田代島', ['田代島']],
  ['新宿', ['新宿']],
  ['福島', ['福島県', '福島市']],
  ['岡山県', ['岡山県']],
  ['川崎', ['川崎市']],
  ['長崎', ['長崎市', '長崎県']],
  ['長崎県', ['長崎県']],
  ['中欧', ['中央ヨーロッパ']],
  ['徳島県', ['徳島県']],
  ['熊本県', ['熊本県']],
  ['山中湖', ['山中湖']],
  ['奈良', ['奈良市', '奈良県']],
  ['神奈川県', ['神奈川県']],
  ['鹿児島県', ['鹿児島県']],
  ['香川県', ['香川県']],
  ['奈良県', ['奈良県']],
  ['群馬県', ['群馬県']],
  ['仙台', ['仙台市']],
  ['南極圏', ['南極圏']],
  ['埼玉県', ['埼玉県']],
  ['沖縄県', ['沖縄県']],
  ['岐阜県', ['岐阜県']],
  ['渋谷', ['渋谷']],
  ['軍艦島', ['端島 (長崎県)']],
  ['伊勢', ['伊勢市']],
  ['淀川', ['淀川']],
  ['愛媛県', ['愛媛県']],
  ['平壌', ['平壌市']],
  ['蒙古', ['モンゴル高原', '外蒙古']],
  ['茨城県', ['茨城県']],
  ['栃木県', ['栃木県']],
  ['東亜', ['東アジア', '大東亜共栄圏']],
  ['日本', ['日本']],
  ['九州', ['九州']],
  ['本州', ['本州']],
  ['中国', ['中華人民共和国']],
  ['四国', ['四国']],
  ['中東', ['中東']],
  ['東京', ['東京']],
  ['南米', ['南アメリカ']],
  ['北海道', ['北海道']],
  ['地中海', ['地中海']],
  ['名古屋', ['名古屋市']],
  ['太平洋', ['太平洋']],
  ['英国', ['イギリス']],
  ['京都', ['京都市']],
  ['阪神', ['阪神間', '阪神']],
  ['関西', ['関西']],
  ['大阪', ['大阪市']],
  ['愛知県', ['愛知県']],
  ['銀座', ['銀座']],
  ['横浜', ['横浜市']],
  ['韓国', ['大韓民国']],
  ['富士山', ['富士山']],
  ['台湾', ['台湾']],
  ['香港', ['香港']],
  ['沖縄', ['沖縄県']],
  ['岐阜', ['岐阜市', '岐阜県']],
  ['関東', ['関東地方']],
  ['皇居', ['皇居']],
  ['エッフェル塔', ['エッフェル塔']],
  ['黒潮', ['黒潮']],
  ['欧米', ['欧米']],
  // Hard-to-match / short Jōyō section words backed by Japanese Wikipedia
  ['串', ['串', '串焼き']],
  ['柿', ['カキノキ', '柿']],
  ['薪', ['薪']],
  ['臼', ['臼', '石臼']],
  ['畝', ['畝', '畝 (単位)']],
  ['斤', ['斤', '食パン']],
  ['厘', ['厘']],
  ['丙', ['十干', '丙']],
  ['壱', ['大字 (数字)']],
  ['弐', ['大字 (数字)', '弐']],
  ['右舷', ['舷', '右舷']],
  ['翁', ['翁']],
  ['窯', ['窯']],
  ['蚕', ['カイコ']],
  ['繭', ['繭']],
  ['侯爵', ['侯爵']],
  ['瑠璃', ['瑠璃']],
  ['謁見', ['謁見']],
  ['御璽', ['御璽', '天皇御璽']],
  ['楷書', ['楷書体']],
  ['謄写版', ['謄写版']],
];

function cleanWikiSentence(s, targetWord = '') {
  // Guard against flattened disambiguation items like "白菊（しらぎく）花が白いキク..."
  if (targetWord) {
    const brokenAfterParen = new RegExp(
      `^${escapeRegExp(targetWord)}[（(][^）)]*[）)](?![はがをにでとへもやの、。または])`
    );
    if (brokenAfterParen.test(s.trim())) return '';
  }
  return s
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[（(][ぁ-んァ-ヶー・\s]{1,12}[）)]/g, '')
    .replace(/[（(](?:[^）)]*(?:[ぁ-ん]{2,}|[ァ-ヶー]{3,}|英語?:|旧字体:|ポルトガル語:|朝鮮語:|簡体字|繁体字)[^）)]*)[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/^[、。・\s]+/, '')
    .trim();
}

function hasBalancedQuotes(s) {
  return (
    (s.match(/「/g) || []).length === (s.match(/」/g) || []).length &&
    (s.match(/『/g) || []).length === (s.match(/』/g) || []).length
  );
}

function extractWikiSentencesForPlace(extractText, targetWord) {
  if (!extractText || !targetWord) return [];
  const cleaned = extractText.replace(/^=+[^=]+=+\s*$/gm, '\n').replace(/\n+/g, '\n');
  if (/曖昧さ回避のためのページ|以下のいずれかを指す/.test(cleaned)) {
    return [];
  }
  const strictBody = [];
  const strictLead = [];
  const relaxed = [];
  const seen = new Set();

  for (const para of cleaned.split('\n')) {
    const line = para.trim();
    if (!line || line.length < 12) continue;
    for (const rawS of line.split(/(?<=。)/)) {
      if (rawS.includes(' - ')) continue;
      const s = cleanWikiSentence(rawS, targetWord);
      if (
        !s ||
        !s.endsWith('。') ||
        seen.has(s) ||
        /[=＝（）()【】]/.test(s) ||
        !hasBalancedQuotes(s) ||
        /曖昧さ回避|リダイレクト|参照|一覧|出典|ISBN|以下の|下記|次のような|次の通り|から構成される|などとも呼ばれる|人名|名字|姓の一つ|固有名詞|の略称/.test(s) ||
        /^[0-9０-９]{4}年/.test(s)
      ) {
        continue;
      }
      const matchIdx = s.indexOf(targetWord);
      if (matchIdx < 0) continue;
      // Boundary check so single-kanji words do not match inside unrelated compounds
      const prev = matchIdx > 0 ? s[matchIdx - 1] : '';
      const next = matchIdx + targetWord.length < s.length ? s[matchIdx + targetWord.length] : '';
      if (KANJI_REGEX.test(prev) || KANJI_REGEX.test(next)) continue;
      if (Array.from(targetWord).length === 1) {
        const prevOk = prev === '' || !/[\u3041-\u3096\u30a1-\u30f6ー]/.test(prev) || /[はがをにでとへもやかの]/.test(prev);
        const nextOk = next === '' || !/[\u3041-\u3096\u30a1-\u30f6ー]/.test(next) || /[はがをにでとへもやのだ]/.test(next);
        if (!prevOk || !nextOk) continue;
      }
      seen.add(s);
      if (s.length >= 14 && s.length <= 85) {
        if (s.startsWith(`${targetWord}は`) || s.startsWith(`${targetWord}とは`)) {
          strictLead.push(s);
        } else {
          strictBody.push(s);
        }
      } else if (s.length >= 12 && s.length <= 120) {
        relaxed.push(s);
      }
    }
  }

  return [...strictBody, ...strictLead, ...relaxed];
}

async function fetchWikipediaExtract(title) {
  const url =
    'https://ja.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=' +
    encodeURIComponent(title);
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'KotonohaFlashcards/1.0 (https://kotonoha-flashcards.example; educational)',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return '';
  const text = await res.text();
  if (!text.startsWith('{')) return '';
  const data = JSON.parse(text);
  const page = Object.values(data.query?.pages || {})[0];
  return page?.extract || '';
}

function buildJoyoKanjiOut(kanjiAllRaw) {
  const joyoOut = {};
  for (const [ch, entry] of Object.entries(kanjiAllRaw)) {
    if (entry.grade === null || entry.grade === undefined || entry.grade > 8) continue;
    joyoOut[ch] = {
      c: ch,
      g: entry.grade,
      j: entry.jlpt_new ?? null,
      f: entry.freq ?? null,
      s: entry.strokes ?? 0,
      wk: entry.wk_level || null,
      on: entry.readings_on || [],
      kun: entry.readings_kun || [],
      m: entry.meanings || [],
    };
  }
  return joyoOut;
}

async function ensureJoyoKanjiFile() {
  const targetPath = path.join(DATA_DIR, 'joyoKanji.json');
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 1000) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const kanjiAllRaw = await fetchJson(
    'https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji.json'
  );
  const joyoOut = buildJoyoKanjiOut(kanjiAllRaw);
  fs.writeFileSync(targetPath, JSON.stringify(joyoOut));
  console.log(`[kotonoha] Generated joyoKanji.json (${Object.keys(joyoOut).length} Joyo kanji).`);
}

let pendingBuild = null;

export async function ensureDatasets() {
  await ensureJoyoKanjiFile();
  if (allDatasetsReady()) return;
  if (pendingBuild) return pendingBuild;

  pendingBuild = (async () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    console.log('[kotonoha] Building datasets in src/data/ ...');

    const [
      kanjiAllRaw,
      ebieki,
      jmdictTgz,
      furiganaTgz,
      kvgZip,
      ...allJlptCsvs
    ] = await Promise.all([
      fetchJson('https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji.json'),
      fetchJson('https://raw.githubusercontent.com/fasiha/ebieki/master/table.json'),
      fetchBuffer('https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261208010459/jmdict-examples-eng-3.6.2%2B20261208010459.json.tgz'),
      fetchBuffer('https://github.com/Doublevil/JmdictFurigana/releases/download/2.3.1%2B2026-11-25/JmdictFurigana.json.tar.gz'),
      fetchBuffer('https://github.com/KanjiVG/kanjivg/releases/download/r20260714/kanjivg-20260714-main.zip'),
      ...[5, 4, 3, 2, 1].map((lvl) =>
        fetchText(`https://raw.githubusercontent.com/jamsinclair/open-anki-jlpt-decks/main/src/n${lvl}.csv`)
      ),
      ...[5, 4, 3, 2, 1].map((lvl) =>
        fetchText(`https://raw.githubusercontent.com/evanclan/OpenJLPT/main/data/csv/vocab-n${lvl}.csv`)
      ),
    ]);

    console.log('[kotonoha] Fetched core archives.');
    const openAnkiCsvs = allJlptCsvs.slice(0, 5);
    const openJlptCsvs = allJlptCsvs.slice(5, 10);

    // 1. Parse JMdict first so JLPT resolution can validate kanji forms and readings
    const jmdict = JSON.parse(extractTarGzFirstJson(jmdictTgz));
    const jmdictById = new Map();
    const jmdictByWordReading = new Map();
    const jmdictByWord = new Map();
    for (const w of jmdict.words) {
      jmdictById.set(String(w.id), w);
      for (const k of w.kanji) {
        if (!jmdictByWord.has(k.text)) jmdictByWord.set(k.text, w);
        for (const r of w.kana) {
          if (r.appliesToKanji.includes('*') || r.appliesToKanji.includes(k.text)) {
            const key = `${k.text}・${katakanaToHiragana(r.text)}`;
            if (!jmdictByWordReading.has(key)) {
              jmdictByWordReading.set(key, w);
            }
          }
        }
      }
    }

    // 2. JLPT + OpenJLPT N5..N1 map (highest level / earliest introduction wins: 5 > 4 > 3 > 2 > 1)
    const jlptByWordReading = new Map();
    const jlptRowByKey = new Map();
    const ojExamplesByWord = new Map();
    const ojKanaExamplesByWord = new Map();
    const ojExamplesByReading = new Map();
    const ojKanaExamplesByReading = new Map();
    const ojAllSentences = [];
    const lvls = [5, 4, 3, 2, 1];

    const recordJlptRow = (w, r, lvl, g, jmOverride) => {
      if (!w || !r || !hasKanji(w)) return;
      const key = `${w}・${r}`;
      const prevLvl = jlptByWordReading.get(key) || 0;
      if (lvl > prevLvl) {
        jlptByWordReading.set(key, lvl);
      }
      const existing = jlptRowByKey.get(key);
      if (!existing) {
        jlptRowByKey.set(key, { w, r, g: g || '', bv: lvl, jm: jmOverride || null });
      } else {
        if (lvl > existing.bv) existing.bv = lvl;
        if (!existing.g && g) existing.g = g;
        if (!existing.jm && jmOverride) existing.jm = jmOverride;
      }
    };

    // 2a. Bunpro overrides first
    for (const [w, r, bv, , g] of BUNPRO_VOCAB_OVERRIDES) {
      recordJlptRow(w, katakanaToHiragana(r), bv, g, jmdictByWordReading.get(`${w}・${katakanaToHiragana(r)}`));
    }

    // 2b. open-anki-jlpt-decks (n5..n1.csv)
    for (let idx = 0; idx < lvls.length; idx++) {
      const lvl = lvls[idx];
      const lines = openAnkiCsvs[idx].trim().split('\n');
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const pair = normalizeJlptPair(cols[0], cols[1]);
        const meaning = (cols[2] || '').trim();
        if (!pair || !hasKanji(pair.w)) continue;
        recordJlptRow(pair.w, pair.r, lvl, meaning, null);
      }
    }

    // 2c. OpenJLPT (vocab-n5..n1.csv) with other_forms, jmdict_id kanji resolution, and example sentences
    const isGoodPrimaryKanji = (kObj, allowAteji) => {
      if (!kObj || !kObj.common || !hasKanji(kObj.text)) return false;
      const badTags = allowAteji ? ['rK', 'sK', 'oK', 'iK'] : ['rK', 'sK', 'oK', 'iK', 'ateji'];
      return !(kObj.tags || []).some((t) => badTags.includes(t));
    };

    for (let idx = 0; idx < lvls.length; idx++) {
      const lvl = lvls[idx];
      const lines = openJlptCsvs[idx].trim().split('\n');
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const rawWord = (cols[1] || '').trim();
        const rawReading = katakanaToHiragana((cols[2] || '').trim());
        const meanings = (cols[4] || '').trim();
        const pos = (cols[6] || '').trim();
        const jmId = (cols[7] || '').trim();
        const otherFormsRaw = (cols[8] || '').trim();
        const exJa = (cols[9] || '').trim();
        const exEn = (cols[10] || '').trim();
        if (!rawWord || !rawReading) continue;

        let chosenWord = null;
        let chosenReading = rawReading;
        let matchedJm = null;

        if (hasKanji(rawWord)) {
          const pair = normalizeJlptPair(rawWord, rawReading);
          if (pair && hasKanji(pair.w)) {
            chosenWord = pair.w;
            chosenReading = pair.r;
            matchedJm = jmdictByWordReading.get(`${chosenWord}・${chosenReading}`) || jmdictById.get(jmId) || null;
          }
        } else if (!/[\u30a0-\u30ff]/.test(rawWord)) {
          // Pure hiragana entry: resolve primary kanji form (e.g., ご馳走さま, ご馳走, 鞄, 椅子, 喧嘩, 挨拶)
          let baseW = rawWord;
          let baseR = rawReading;
          if (baseW.endsWith('する') && baseR.endsWith('する') && pos.includes('vs')) {
            baseW = baseW.slice(0, -2);
            baseR = baseR.slice(0, -2);
          }
          if (
            !SKIP_KANA_TO_KANJI.has(rawWord) &&
            !SKIP_KANA_TO_KANJI.has(baseW) &&
            !SKIP_KANA_TO_KANJI.has(baseR)
          ) {
            const jm = jmdictById.get(jmId);
            if (jm && jm.kana.some((k) => katakanaToHiragana(k.text) === baseR)) {
              const otherForms = otherFormsRaw.split(';').map((s) => s.trim()).filter(Boolean);
              for (const f of otherForms) {
                const pairF = normalizeJlptPair(f, baseR);
                if (!pairF || !hasKanji(pairF.w)) continue;
                const kMatch = jm.kanji.find((k) => k.text === f && isGoodPrimaryKanji(k, true));
                if (kMatch) {
                  chosenWord = pairF.w;
                  chosenReading = pairF.r;
                  matchedJm = jm;
                  break;
                }
              }
              if (!chosenWord && !/\b(prt|conj|int|pn|aux)\b/.test(pos) && glossOverlap(meanings, jm)) {
                const kMatch = jm.kanji.find((k) => isGoodPrimaryKanji(k, false));
                if (kMatch) {
                  const pairK = normalizeJlptPair(kMatch.text, baseR);
                  if (pairK && hasKanji(pairK.w)) {
                    chosenWord = pairK.w;
                    chosenReading = pairK.r;
                    matchedJm = jm;
                  }
                }
              }
            }
          }
        }

        if (exJa && exEn) {
          const exReadingKey = katakanaToHiragana(rawReading.replace(/する$/, ''));
          const matchedKanjiSurface = chosenWord
            ? findConjugatedSurface(chosenWord, chosenReading, exJa)
            : null;
          if (chosenWord && matchedKanjiSurface) {
            if (!ojExamplesByWord.has(chosenWord)) ojExamplesByWord.set(chosenWord, []);
            const arr = ojExamplesByWord.get(chosenWord);
            if (arr.length < 3 && !arr.some((x) => x.ja === exJa)) {
              arr.push({ ja: exJa, en: exEn, surface: matchedKanjiSurface });
            }
          } else {
            const matchedKanaSurface = findConjugatedSurface(exReadingKey, exReadingKey, exJa);
            if (matchedKanaSurface) {
              if (chosenWord) {
                if (!ojKanaExamplesByWord.has(chosenWord)) ojKanaExamplesByWord.set(chosenWord, []);
                const arr = ojKanaExamplesByWord.get(chosenWord);
                if (arr.length < 3 && !arr.some((x) => x.ja === exJa)) {
                  arr.push({ ja: exJa, en: exEn, surface: matchedKanaSurface });
                }
              }
              const jmConcept = matchedJm || jmdictById.get(jmId);
              if (jmConcept) {
                const jmKanas = new Set(jmConcept.kana.map((k) => katakanaToHiragana(k.text)));
                if (jmKanas.has(exReadingKey)) {
                  for (const kObj of jmConcept.kanji) {
                    if (!kObj.text || kObj.text === chosenWord) continue;
                    if (!ojKanaExamplesByWord.has(kObj.text)) ojKanaExamplesByWord.set(kObj.text, []);
                    const arr = ojKanaExamplesByWord.get(kObj.text);
                    if (arr.length < 3 && !arr.some((x) => x.ja === exJa)) {
                      arr.push({ ja: exJa, en: exEn, surface: matchedKanaSurface });
                    }
                  }
                }
              }
              if (!ojKanaExamplesByReading.has(exReadingKey)) ojKanaExamplesByReading.set(exReadingKey, []);
              const rArr = ojKanaExamplesByReading.get(exReadingKey);
              if (rArr.length < 4 && !rArr.some((x) => x.ja === exJa)) {
                rArr.push({ ja: exJa, en: exEn, surface: matchedKanaSurface });
              }
            }
            if (exReadingKey.length >= 3 && exJa.includes(exReadingKey)) {
              if (!ojExamplesByReading.has(exReadingKey)) ojExamplesByReading.set(exReadingKey, []);
              const arr = ojExamplesByReading.get(exReadingKey);
              if (arr.length < 2 && !arr.some((x) => x.ja === exJa)) {
                arr.push({ ja: exJa, en: exEn });
              }
            }
          }
          ojAllSentences.push({ ja: exJa, en: exEn });
        }

        if (chosenWord) {
          recordJlptRow(chosenWord, chosenReading, lvl, meanings, matchedJm);
        }
      }
    }

    const jlptRows = Array.from(jlptRowByKey.values());

    // 3. wkBunproVocab.json
    const wkBunproVocab = [];
    const seenWkVocabKeys = new Set();
    let syntheticId = 10_000_000;

    for (const entry of ebieki) {
      const rawW = entry.card?.kanji;
      const level = entry.card?.level;
      const kanas = entry.card?.kanas || [];
      if (!rawW || typeof level !== 'number' || kanas.length === 0) continue;
      if (/[0-9０-９]/.test(rawW)) continue;
      const w = rawW.replace(/〜/g, '');
      if (!w) continue;

      const rawId = Number(entry.glossObj?.id);
      const id = Number.isFinite(rawId) && rawId >= 1_000_000 ? rawId : syntheticId++;

      const { pos, g: jmGloss } = extractPosAndGloss(entry.glossObj);
      const fallbackGloss = (entry.glossStr || entry.card?.gloss || '').split(';')[0].trim();
      const g = jmGloss || fallbackGloss;

      const seenReadings = new Set();
      for (const rawKana of kanas) {
        const r = katakanaToHiragana(rawKana.trim());
        if (!r || seenReadings.has(r)) continue;
        seenReadings.add(r);
        const key = `${w}・${r}`;
        if (seenWkVocabKeys.has(key)) continue;
        seenWkVocabKeys.add(key);
        wkBunproVocab.push({
          id,
          w,
          r,
          wk: level,
          bv: jlptByWordReading.get(key) || 0,
          pos,
          g,
        });
      }
    }

    // Core WaniKani curriculum vocab omitted from older fasiha/ebieki snapshot
    const WK_MISSING_ADDITIONS = [
      { id: 1251670, w: '経由', r: 'けいゆ', wk: 20, bv: 3, pos: 'n', g: 'going through, going via, going by way of' },
      { id: 1450200, w: '統一', r: 'とういつ', wk: 27, bv: 3, pos: 'n', g: 'unity, consolidation, uniformity' },
      { id: 1185950, w: '外科', r: 'げか', wk: 6, bv: 3, pos: 'n', g: 'surgery, department of surgery' },
      { id: 1236100, w: '教わる', r: 'おそわる', wk: 9, bv: 3, pos: 'v5r', g: 'to be taught, to learn' },
      { id: 1221460, w: '記す', r: 'しるす', wk: 9, bv: 2, pos: 'v5s', g: 'to note, to write down' },
      { id: 1196970, w: '開く', r: 'ひらく', wk: 12, bv: 4, pos: 'v5k', g: 'to open, to undo, to unseal' },
      { id: 1245840, w: '競馬', r: 'けいば', wk: 14, bv: 3, pos: 'n', g: 'horse racing' },
      { id: 1152760, w: '一切', r: 'いっさい', wk: 20, bv: 1, pos: 'n', g: 'all, everything, without exception' },
      { id: 1589700, w: '苺', r: 'いちご', wk: 14, bv: 0, pos: 'n', g: 'strawberry' },
    ];
    for (const add of WK_MISSING_ADDITIONS) {
      const key = `${add.w}・${add.r}`;
      if (!seenWkVocabKeys.has(key)) {
        seenWkVocabKeys.add(key);
        wkBunproVocab.push({ ...add, bv: jlptByWordReading.get(key) || add.bv });
      }
    }

    // Recover ebieki-omitted 2-kanji on'yomi JLPT compounds ONLY when they introduce
    // a WK kanji on'yomi reading not yet covered in ebieki / WK_MISSING_ADDITIONS,
    // without lowering the WK level of any already-covered reading (e.g., 一・いつ at WK 27).
    const cleanStem = (raw) => {
      const h = katakanaToHiragana(raw.replace(/^[!^]/, '').replace(/-/g, ''));
      const dot = h.indexOf('.');
      return dot >= 0 ? h.slice(0, dot) : h;
    };
    const RENDAKU_FWD = {
      か: 'が', き: 'ぎ', く: 'ぐ', け: 'げ', こ: 'ご',
      さ: 'ざ', し: 'じ', す: 'ず', せ: 'ぜ', そ: 'ぞ',
      た: 'だ', ち: 'ぢ', つ: 'づ', て: 'で', と: 'ど',
      は: 'ば', ひ: 'び', ふ: 'ぶ', へ: 'べ', ほ: 'ぼ',
    };
    const HANDAKU_FWD = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' };
    const candCache = new Map();
    const getCands = (ch) => {
      if (candCache.has(ch)) return candCache.get(ch);
      const entry = kanjiAllRaw[ch];
      if (!entry) { candCache.set(ch, []); return []; }
      const stems = new Set();
      for (const r of [...(entry.readings_on || []), ...(entry.readings_kun || [])]) {
        const s = cleanStem(r);
        if (s) stems.add(s);
        const noDot = katakanaToHiragana(r.replace(/^[!^]/, '').replace(/-/g, '').replace(/\./g, ''));
        if (noDot && noDot !== s) stems.add(noDot);
      }
      const out = [];
      for (const base of stems) {
        out.push({ match: base, base });
        const f = base[0];
        if (RENDAKU_FWD[f]) out.push({ match: RENDAKU_FWD[f] + base.slice(1), base });
        if (f === 'ち') out.push({ match: 'じ' + base.slice(1), base });
        if (f === 'つ') out.push({ match: 'ず' + base.slice(1), base });
        if (HANDAKU_FWD[f]) out.push({ match: HANDAKU_FWD[f] + base.slice(1), base });
        if (/[ちつくき]$/.test(base)) {
          out.push({ match: base.length === 1 ? `${base}っ` : `${base.slice(0, -1)}っ`, base });
        }
      }
      out.sort((a, b) => b.match.length - a.match.length);
      candCache.set(ch, out);
      return out;
    };
    const decomposePairs = (word, reading) => {
      const chars = Array.from(word);
      const dp = (ci, ri) => {
        if (ci === chars.length && ri === reading.length) return [];
        if (ci === chars.length || ri > reading.length) return null;
        const ch = chars[ci];
        if (ch === '々' && ci > 0 && kanjiAllRaw[chars[ci - 1]]) {
          for (const c of getCands(chars[ci - 1])) {
            if (reading.startsWith(c.match, ri)) {
              const sub = dp(ci + 1, ri + c.match.length);
              if (sub) return [`${chars[ci - 1]}・${c.base}`, ...sub];
            }
          }
          return null;
        }
        if (!kanjiAllRaw[ch]) {
          const h = katakanaToHiragana(ch);
          return reading.startsWith(h, ri) ? dp(ci + 1, ri + h.length) : null;
        }
        for (const c of getCands(ch)) {
          if (reading.startsWith(c.match, ri)) {
            const sub = dp(ci + 1, ri + c.match.length);
            if (sub) return [`${ch}・${c.base}`, ...sub];
          }
        }
        return null;
      };
      return dp(0, 0);
    };

    const minCoveredWkByPair = new Map();
    for (const v of wkBunproVocab) {
      if (typeof v.wk !== 'number') continue;
      const pairs = decomposePairs(v.w, v.r);
      if (!pairs) continue;
      for (const p of pairs) {
        const prev = minCoveredWkByPair.get(p);
        if (prev === undefined || v.wk < prev) minCoveredWkByPair.set(p, v.wk);
      }
    }

    const cleanWkOn = (ch) =>
      (kanjiAllRaw[ch]?.wk_readings_on || [])
        .filter((x) => !x.startsWith('!'))
        .map((x) => katakanaToHiragana(x.replace(/^[!^]/, '')));
    const wkOnSetCache = new Map();
    const getWkOnSet = (ch) => {
      if (!wkOnSetCache.has(ch)) wkOnSetCache.set(ch, new Set(cleanWkOn(ch)));
      return wkOnSetCache.get(ch);
    };

    const recoveryCandidates = [];
    for (const row of jlptRows) {
      const key = `${row.w}・${row.r}`;
      if (seenWkVocabKeys.has(key)) continue;
      const chars = Array.from(row.w);
      if (chars.length !== 2) continue;
      if (!chars.every((ch) => kanjiAllRaw[ch]?.wk_level > 0)) continue;
      const [c1, c2] = chars;
      const on1 = getWkOnSet(c1);
      const on2 = getWkOnSet(c2);
      if (on1.size === 0 || on2.size === 0) continue;

      let matchedPair = null;
      for (const r1 of on1) {
        for (const r2 of on2) {
          if (r1 + r2 === row.r) {
            matchedPair = [`${c1}・${r1}`, `${c2}・${r2}`];
            break;
          }
        }
        if (matchedPair) break;
      }
      if (!matchedPair) continue;

      const jm = jmdictByWordReading.get(key) || row.jm;
      if (!jm) continue;
      const kObj = jm.kanji.find((k) => k.text === row.w);
      if (kObj && !kObj.common) continue;

      const wkLevel = Math.max(kanjiAllRaw[c1].wk_level, kanjiAllRaw[c2].wk_level);
      recoveryCandidates.push({ row, key, jm, wkLevel, p1: matchedPair[0], p2: matchedPair[1] });
    }

    // Prefer earliest WK level and highest JLPT commonality (N5 -> N1) when introducing missing readings
    recoveryCandidates.sort((a, b) => a.wkLevel - b.wkLevel || b.row.bv - a.row.bv);

    for (const cand of recoveryCandidates) {
      const { row, key, jm, wkLevel, p1, p2 } = cand;
      if (seenWkVocabKeys.has(key)) continue;
      const cur1 = minCoveredWkByPair.get(p1);
      const cur2 = minCoveredWkByPair.get(p2);
      // Only promote if at least one reading isn't covered yet, and neither covered reading gets shifted earlier
      if (cur1 !== undefined && cur2 !== undefined) continue;
      if (cur1 !== undefined && cur1 > wkLevel) continue;
      if (cur2 !== undefined && cur2 > wkLevel) continue;

      const { pos, g } = extractPosAndGloss(jm);
      seenWkVocabKeys.add(key);
      if (cur1 === undefined || wkLevel < cur1) minCoveredWkByPair.set(p1, wkLevel);
      if (cur2 === undefined || wkLevel < cur2) minCoveredWkByPair.set(p2, wkLevel);
      wkBunproVocab.push({
        id: Number(jm.id),
        w: row.w,
        r: row.r,
        wk: wkLevel,
        bv: row.bv,
        pos,
        g: g || row.g,
      });
    }

    let extraId = 991_000;
    for (const [w, rRaw, wkOverride] of MUST_HAVE_EXTRA) {
      const r = katakanaToHiragana(rRaw);
      const key = `${w}・${r}`;
      if (seenWkVocabKeys.has(key)) continue;
      const jm = jmdictByWordReading.get(key) || jmdictByWord.get(w);
      const { pos, g } = extractPosAndGloss(jm);
      seenWkVocabKeys.add(key);
      wkBunproVocab.push({
        id: extraId++,
        w,
        r,
        wk: wkOverride || 'other',
        bv: jlptByWordReading.get(key) || 0,
        pos: pos || 'n',
        g: g || w,
      });
    }

    // 4. bunproExtraVocab.json
    const bunproExtraVocab = [];
    const seenBpKeys = new Set();
    for (const row of jlptRows) {
      const key = `${row.w}・${row.r}`;
      if (seenWkVocabKeys.has(key) || seenBpKeys.has(key)) continue;
      const jm = jmdictByWordReading.get(key) || row.jm;
      if (!jm) continue;
      const kObj = jm.kanji.find((k) => k.text === row.w);
      if (kObj && (kObj.tags || []).some((t) => ['sK', 'oK', 'iK'].includes(t))) continue;
      seenBpKeys.add(key);
      const { pos, g } = extractPosAndGloss(jm);
      bunproExtraVocab.push({
        id: Number(jm.id),
        w: row.w,
        r: row.r,
        wk: 'other',
        bv: row.bv,
        pos,
        g: g || row.g,
      });
    }

    // 5. yojiVocab.json
    const yojiVocab = [];
    const seenYoji = new Set();
    for (const w of jmdict.words) {
      const isYoji = w.sense.some((s) => (s.misc || []).includes('yoji'));
      if (!isYoji) continue;
      const kObj =
        w.kanji.find((k) => k.common && hasKanji(k.text)) ||
        w.kanji.find((k) => hasKanji(k.text));
      const rObj = w.kana.find((k) => k.common) || w.kana[0];
      if (!kObj || !rObj) continue;
      const wordText = kObj.text;
      const readText = katakanaToHiragana(rObj.text);
      if (Array.from(wordText).length !== 4) continue;
      const key = `${wordText}・${readText}`;
      if (seenYoji.has(key)) continue;
      seenYoji.add(key);
      const { pos, g } = extractPosAndGloss(w);
      yojiVocab.push({ id: Number(w.id), w: wordText, r: readText, pos, g });
    }

    // 5b. joyoVocab.json
    const joyoVocab = [];
    const seenJoyo = new Set();
    let joyoSynthId = 995_000;
    for (const [w, rRaw] of JOYO_GAP_CURATED) {
      const r = katakanaToHiragana(rRaw);
      const key = `${w}・${r}`;
      if (seenJoyo.has(key)) continue;
      seenJoyo.add(key);
      const jm = jmdictByWordReading.get(key) || jmdictByWord.get(w);
      const { pos, g } = extractPosAndGloss(jm);
      joyoVocab.push({
        id: jm ? Number(jm.id) : joyoSynthId++,
        w,
        r,
        pos: pos || 'n',
        g: g || w,
      });
    }

    // 6. wkKanji.json: all WaniKani kanji (wk: 1..60), all Jōyō kanji, + non-WK KANJIDIC2 kanji used in vocab
    const wkKanjiOut = {};
    const addKanjiEntry = (ch, entry) => {
      const meanings = (
        entry.wk_meanings && entry.wk_meanings.length > 0 ? entry.wk_meanings : entry.meanings || []
      ).map((m) => m.replace(/^[\^!]/, ''));
      wkKanjiOut[ch] = {
        c: ch,
        wk: entry.wk_level || 0,
        on: entry.readings_on || [],
        kun: entry.readings_kun || [],
        m: meanings,
        st: '',
      };
    };

    for (const [ch, entry] of Object.entries(kanjiAllRaw)) {
      if (entry.wk_level || (entry.grade !== null && entry.grade !== undefined && entry.grade <= 8)) {
        addKanjiEntry(ch, entry);
      }
    }
    for (const list of [wkBunproVocab, bunproExtraVocab, yojiVocab, joyoVocab]) {
      for (const item of list) {
        for (const ch of Array.from(item.w)) {
          if (KANJI_REGEX.test(ch) && !wkKanjiOut[ch] && kanjiAllRaw[ch]) {
            addKanjiEntry(ch, kanjiAllRaw[ch]);
          }
        }
      }
    }
    if (wkKanjiOut['苺']) {
      wkKanjiOut['苺'].wk = 14;
    }

    // 7. JmdictFurigana index for sentence markup
    console.log('[kotonoha] Parsing JmdictFurigana & indexing JMdict sentences...');
    const jfRaw = extractTarGzFirstJson(furiganaTgz).replace(/^\uFEFF/, '');
    const jfList = JSON.parse(jfRaw);
    const furiganaByWordReading = new Map();
    const furiganaByText = new Map();
    for (const item of jfList) {
      if (!item.text || !item.furigana) continue;
      const markup = furiganaPartsToMarkup(item.furigana);
      const key = `${item.text}・${katakanaToHiragana(item.reading || '')}`;
      if (!furiganaByWordReading.has(key)) {
        furiganaByWordReading.set(key, markup);
      }
      if (!furiganaByText.has(item.text)) {
        furiganaByText.set(item.text, markup);
      }
    }

    const readingByWord = new Map();
    const readingsSetByWord = new Map();
    for (const v of [...wkBunproVocab, ...bunproExtraVocab, ...joyoVocab, ...yojiVocab]) {
      if (!readingByWord.has(v.w)) readingByWord.set(v.w, v.r);
      if (!readingsSetByWord.has(v.w)) readingsSetByWord.set(v.w, new Set());
      readingsSetByWord.get(v.w).add(v.r);
    }

    const targetWordsNormal = new Set([
      ...wkBunproVocab.map((v) => v.w),
      ...bunproExtraVocab.map((v) => v.w),
      ...joyoVocab.map((v) => v.w),
    ]);
    const suruTargetsByStem = new Map();
    for (const tw of targetWordsNormal) {
      if (tw.endsWith('する') && hasKanji(tw.slice(0, -2))) {
        const stem = tw.slice(0, -2);
        if (!suruTargetsByStem.has(stem)) suruTargetsByStem.set(stem, []);
        suruTargetsByStem.get(stem).push(tw);
      }
    }
    const targetWordsYoji = new Set(yojiVocab.map((v) => v.w));

    const normalizeDigitToKanjiWord = (str) => {
      if (!/[0-9０-９]/.test(str)) return str;
      let s = str.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
      s = s.replace(/^10(?!\d)/, '十');
      return s.replace(/[0-9]/g, (d) => '〇一二三四五六七八九'[Number(d)]);
    };

    const kanjiSkeleton = (str) => {
      const out = [];
      const chars = Array.from(str || '');
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i] === '々' && i > 0 ? chars[i - 1] : chars[i];
        if (KANJI_REGEX.test(ch)) out.push(ch);
      }
      return out.join('');
    };

    const targetBySkeleton = new Map();
    for (const tw of targetWordsNormal) {
      const sk = kanjiSkeleton(tw);
      if (!sk) continue;
      if (!targetBySkeleton.has(sk)) targetBySkeleton.set(sk, []);
      targetBySkeleton.get(sk).push(tw);
    }

    // Track same-kanji okurigana variants (e.g. 当り <-> 当たり, 落し物 <-> 落とし物, 果して <-> 果たして)
    const okuriSiblingsByWord = new Map();
    const addOkuriSibling = (targetW, sibW) => {
      if (!targetW || !sibW || targetW === sibW) return;
      if (!okuriSiblingsByWord.has(targetW)) okuriSiblingsByWord.set(targetW, new Set());
      okuriSiblingsByWord.get(targetW).add(sibW);
    };
    for (const list of targetBySkeleton.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i++) {
        for (let j = 0; j < list.length; j++) {
          if (i === j) continue;
          const rA = readingsSetByWord.get(list[i]);
          const rB = readingsSetByWord.get(list[j]);
          if (rA && rB && Array.from(rA).some((r) => rB.has(r))) {
            addOkuriSibling(list[i], list[j]);
          }
        }
      }
    }

    const tatoebaPool = {};
    const okuriSiblingPool = {};
    const tatoebaKanaFallbackPool = {};
    const yojiTatoebaPool = {};

    const addExample = (pool, wordKey, tuple) => {
      if (!pool[wordKey]) pool[wordKey] = [];
      const arr = pool[wordKey];
      if (arr.length >= 3) return;
      if (arr.some((x) => x[1] === tuple[1])) return;
      arr.push(tuple);
    };

    const ukTargetWords = new Set();
    const allRealSentences = [];
    const seenRealSentenceTexts = new Set();

    for (const w of jmdict.words) {
      // Index ALL translated JMdict/Tatoeba sentences first so Pass 1 / 1b / 1c can search kana-only and variant entries too
      for (const s of w.sense) {
        if (!s.examples || s.examples.length === 0) continue;
        for (const ex of s.examples) {
          const jpnSent = ex.sentences?.find((x) => x.lang === 'jpn')?.text;
          const engSent = ex.sentences?.find((x) => x.lang === 'eng')?.text;
          if (!jpnSent || !engSent) continue;
          if (!seenRealSentenceTexts.has(jpnSent)) {
            seenRealSentenceTexts.add(jpnSent);
            allRealSentences.push({ jpn: jpnSent, eng: engSent });
          }
        }
      }

      const kanjiObjs = w.kanji.filter(
        (k) =>
          targetWordsNormal.has(k.text) ||
          suruTargetsByStem.has(k.text) ||
          targetWordsNormal.has(normalizeDigitToKanjiWord(k.text))
      );
      const kanjiTexts = w.kanji.map((k) => k.text);
      const matchesYoji = kanjiTexts.some((t) => targetWordsYoji.has(t));
      if (kanjiObjs.length === 0 && !matchesYoji) continue;

      const wKanaSet = new Set(w.kana.map((k) => katakanaToHiragana(k.text)));

      // Record same-kanji okurigana sibling forms from JMdict k_ele (e.g., 落とし物 <-> 落し物)
      for (const kObj of kanjiObjs) {
        const kt = kObj.text;
        const ktSk = kanjiSkeleton(kt);
        if (!ktSk) continue;
        const targetReadings = readingsSetByWord.get(kt);
        if (targetReadings && !Array.from(targetReadings).some((r) => wKanaSet.has(r))) continue;
        for (const sibObj of w.kanji) {
          if (sibObj.text !== kt && hasKanji(sibObj.text) && kanjiSkeleton(sibObj.text) === ktSk) {
            if (targetWordsNormal.has(kt)) addOkuriSibling(kt, sibObj.text);
          }
        }
      }

      for (const s of w.sense) {
        const isUk = (s.misc || []).includes('uk');
        if (isUk) {
          for (const kObj of kanjiObjs) {
            const targetReadings = readingsSetByWord.get(kObj.text);
            if (!targetReadings || Array.from(targetReadings).some((r) => wKanaSet.has(r))) {
              ukTargetWords.add(kObj.text);
            }
          }
        }
        if (!s.examples || s.examples.length === 0) continue;
        for (const ex of s.examples) {
          const jpnSent = ex.sentences?.find((x) => x.lang === 'jpn')?.text;
          const engSent = ex.sentences?.find((x) => x.lang === 'eng')?.text;
          if (!jpnSent || !engSent) continue;
          const rawSurface = ex.text || kanjiTexts[0];

          const matchTargets = kanjiTexts.filter((kt) => jpnSent.includes(kt));
          const surface = jpnSent.includes(rawSurface) ? rawSurface : matchTargets[0];

          if (surface && targetWordsNormal.has(surface)) {
            const surfaceReading = readingByWord.get(surface) || '';
            const surfaceMarkup = buildStemMarkup(
              surface,
              surfaceReading,
              surface,
              furiganaByWordReading,
              furiganaByText
            );
            const markup = annotateSentence(jpnSent, surface, surfaceMarkup, furiganaByText);
            addExample(tatoebaPool, surface, [surface, markup, engSent]);
          } else if (matchTargets.some((kt) => targetWordsNormal.has(kt))) {
            for (const kt of matchTargets) {
              if (!targetWordsNormal.has(kt)) continue;
              const ktReading = readingByWord.get(kt) || '';
              const ktMarkup = buildStemMarkup(
                kt,
                ktReading,
                kt,
                furiganaByWordReading,
                furiganaByText
              );
              const markup = annotateSentence(jpnSent, kt, ktMarkup, furiganaByText);
              addExample(tatoebaPool, kt, [kt, markup, engSent]);
            }
          } else if (
            surface &&
            /[0-9０-９]/.test(surface) &&
            targetWordsNormal.has(normalizeDigitToKanjiWord(surface))
          ) {
            const canonicalWord = normalizeDigitToKanjiWord(surface);
            const canonicalReading = readingByWord.get(canonicalWord) || '';
            if (!readingsSetByWord.get(canonicalWord) || Array.from(readingsSetByWord.get(canonicalWord)).some((r) => wKanaSet.has(r))) {
              const surfMarkup = canonicalReading ? `[${surface}|${canonicalReading}]` : surface;
              const markup = annotateSentence(jpnSent, surface, surfMarkup, furiganaByText);
              addExample(tatoebaPool, canonicalWord, [surface, markup, engSent]);
            }
          } else if (kanjiObjs.length > 0 && rawSurface && jpnSent.includes(rawSurface)) {
            if (hasKanji(rawSurface)) {
              // Conjugated kanji surface (e.g., 下げて for 下げる, 写した for 写す) or suru stem
              for (const kObj of kanjiObjs) {
                const kt = kObj.text;
                if (targetWordsNormal.has(kt)) {
                  const ktReading = readingByWord.get(kt) || '';
                  if (Array.from(readingsSetByWord.get(kt) || []).some((r) => wKanaSet.has(r))) {
                    const conjugated = findConjugatedSurface(kt, ktReading, jpnSent);
                    const matchedSurf =
                      conjugated && jpnSent.includes(conjugated)
                        ? conjugated
                        : rawSurface.startsWith(Array.from(kt)[0])
                          ? rawSurface
                          : null;
                    if (matchedSurf) {
                      const surfMarkup = buildStemMarkup(
                        kt,
                        ktReading,
                        matchedSurf,
                        furiganaByWordReading,
                        furiganaByText
                      );
                      const markup = annotateSentence(jpnSent, matchedSurf, surfMarkup, furiganaByText);
                      addExample(tatoebaPool, kt, [matchedSurf, markup, engSent]);
                    }
                  }
                }
                if (suruTargetsByStem.has(kt)) {
                  for (const suruWord of suruTargetsByStem.get(kt)) {
                    const suruReading = readingByWord.get(suruWord) || '';
                    const stemReading = suruReading.endsWith('する') ? suruReading.slice(0, -2) : '';
                    if (stemReading && !wKanaSet.has(stemReading)) continue;
                    const suruMatch = new RegExp(
                      `${escapeRegExp(kt)}(?:する|して|した|したり|したら|します|しました|しません|しない|しなかった|できる|でき|され|し)`
                    ).exec(jpnSent);
                    const matchedSurf = suruMatch ? suruMatch[0] : jpnSent.includes(kt) ? kt : null;
                    if (!matchedSurf) continue;
                    const stemMarkup = buildStemMarkup(
                      kt,
                      stemReading || suruReading,
                      kt,
                      furiganaByWordReading,
                      furiganaByText
                    );
                    const fullSurfMarkup =
                      matchedSurf === kt ? stemMarkup : `${stemMarkup}${matchedSurf.slice(kt.length)}`;
                    const markup = annotateSentence(jpnSent, matchedSurf, fullSurfMarkup, furiganaByText);
                    addExample(tatoebaPool, suruWord, [matchedSurf, markup, engSent]);
                  }
                }
              }
            } else {
              // Pure kana surface inside JMdict word entry (e.g., あります for 有る, あとで for 後で, よそ for 他所, かわいそうな for 可愛そう)
              for (const kObj of kanjiObjs) {
                const kt = kObj.text;
                if (targetWordsNormal.has(kt)) {
                  const targetReadings = readingsSetByWord.get(kt);
                  if (!targetReadings || Array.from(targetReadings).some((r) => wKanaSet.has(r))) {
                    const markup = annotateSentence(jpnSent, rawSurface, rawSurface, furiganaByText);
                    addExample(tatoebaKanaFallbackPool, kt, [
                      rawSurface,
                      markup,
                      engSent,
                      isUk ? 1 : 0,
                    ]);
                  }
                }
                if (suruTargetsByStem.has(kt)) {
                  for (const suruWord of suruTargetsByStem.get(kt)) {
                    const suruReading = readingByWord.get(suruWord) || '';
                    const stemReading = suruReading.endsWith('する') ? suruReading.slice(0, -2) : '';
                    if (stemReading && !wKanaSet.has(stemReading)) continue;
                    const markup = annotateSentence(jpnSent, rawSurface, rawSurface, furiganaByText);
                    addExample(tatoebaKanaFallbackPool, suruWord, [
                      rawSurface,
                      markup,
                      engSent,
                      isUk ? 1 : 0,
                    ]);
                  }
                }
              }
            }

            // Also check same-kanji okurigana sibling variants inside this JMdict entry (e.g. 落とし物 for 落し物)
            for (const kObj of kanjiObjs) {
              const kt = kObj.text;
              if (!targetWordsNormal.has(kt)) continue;
              const ktSk = kanjiSkeleton(kt);
              if (!ktSk) continue;
              const ktReading = readingByWord.get(kt) || '';
              if (!Array.from(readingsSetByWord.get(kt) || []).some((r) => wKanaSet.has(r))) continue;

              for (const sibObj of w.kanji) {
                const sib = sibObj.text;
                if (sib === kt || !hasKanji(sib) || kanjiSkeleton(sib) !== ktSk) continue;
                const matchedSibSurf = jpnSent.includes(sib)
                  ? sib
                  : findConjugatedSurface(sib, ktReading, jpnSent);
                if (!matchedSibSurf || !jpnSent.includes(matchedSibSurf)) continue;
                const surfMarkup = buildStemMarkup(
                  sib,
                  ktReading,
                  matchedSibSurf,
                  furiganaByWordReading,
                  furiganaByText
                );
                const markup = annotateSentence(jpnSent, matchedSibSurf, surfMarkup, furiganaByText);
                addExample(okuriSiblingPool, kt, [matchedSibSurf, markup, engSent]);
              }
            }
          } else if (kanjiObjs.length > 0 && matchTargets.length > 0) {
            // Sentence didn't match target verbatim or via rawSurface, check sibling kanji forms verbatim/conjugated
            for (const kObj of kanjiObjs) {
              const kt = kObj.text;
              if (!targetWordsNormal.has(kt)) continue;
              const ktSk = kanjiSkeleton(kt);
              if (!ktSk) continue;
              const ktReading = readingByWord.get(kt) || '';
              if (!Array.from(readingsSetByWord.get(kt) || []).some((r) => wKanaSet.has(r))) continue;

              for (const sib of matchTargets) {
                if (sib === kt || kanjiSkeleton(sib) !== ktSk) continue;
                const surfMarkup = buildStemMarkup(
                  sib,
                  ktReading,
                  sib,
                  furiganaByWordReading,
                  furiganaByText
                );
                const markup = annotateSentence(jpnSent, sib, surfMarkup, furiganaByText);
                addExample(okuriSiblingPool, kt, [sib, markup, engSent]);
              }
            }
          }

          if (surface && targetWordsYoji.has(surface)) {
            const surfaceReading = readingByWord.get(surface) || '';
            const surfaceMarkup = buildStemMarkup(
              surface,
              surfaceReading,
              surface,
              furiganaByWordReading,
              furiganaByText
            );
            const markup = annotateSentence(jpnSent, surface, surfaceMarkup, furiganaByText);
            addExample(yojiTatoebaPool, surface, [surface, markup, engSent]);
          } else {
            for (const kt of matchTargets) {
              if (targetWordsYoji.has(kt)) {
                const ktReading = readingByWord.get(kt) || '';
                const ktMarkup = buildStemMarkup(
                  kt,
                  ktReading,
                  kt,
                  furiganaByWordReading,
                  furiganaByText
                );
                const markup = annotateSentence(jpnSent, kt, ktMarkup, furiganaByText);
                addExample(yojiTatoebaPool, kt, [kt, markup, engSent]);
              }
            }
          }
        }
      }
    }

    const glossByWord = new Map();
    for (const v of [...wkBunproVocab, ...bunproExtraVocab, ...joyoVocab]) {
      if (!glossByWord.has(v.w) && v.g) glossByWord.set(v.w, v.g);
    }

    // Backfill Tatoeba pool with OpenJLPT examples, same-kanji okurigana siblings, & kana fallbacks
    for (const surface of targetWordsNormal) {
      if ((tatoebaPool[surface]?.length || 0) >= 2) continue;
      const surfaceReading = readingByWord.get(surface) || '';

      // 1. OpenJLPT kanji-form examples (exact or conjugated)
      for (const { ja, en, surface: ojSurf } of ojExamplesByWord.get(surface) || []) {
        if ((tatoebaPool[surface]?.length || 0) >= 2) break;
        const usedSurf = ojSurf || surface;
        const surfMarkup = buildStemMarkup(
          surface,
          surfaceReading,
          usedSurf,
          furiganaByWordReading,
          furiganaByText
        );
        const markup = annotateSentence(ja, usedSurf, surfMarkup, furiganaByText);
        addExample(tatoebaPool, surface, [usedSurf, markup, en]);
      }

      // 1b. Same-kanji okurigana sibling sentences from JMdict or existing tatoebaPool siblings (e.g. 当り <- 当たり, 落し物 <- 落とし物)
      if ((tatoebaPool[surface]?.length || 0) < 2) {
        for (const tuple of okuriSiblingPool[surface] || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          addExample(tatoebaPool, surface, tuple);
        }
        for (const sib of okuriSiblingsByWord.get(surface) || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          for (const tuple of tatoebaPool[sib] || []) {
            if ((tatoebaPool[surface]?.length || 0) >= 2) break;
            addExample(tatoebaPool, surface, tuple);
          }
          for (const { ja, en, surface: ojSurf } of ojExamplesByWord.get(sib) || []) {
            if ((tatoebaPool[surface]?.length || 0) >= 2) break;
            const usedSurf = ojSurf || sib;
            const surfMarkup = buildStemMarkup(
              sib,
              surfaceReading,
              usedSurf,
              furiganaByWordReading,
              furiganaByText
            );
            const markup = annotateSentence(ja, usedSurf, surfMarkup, furiganaByText);
            addExample(tatoebaPool, surface, [usedSurf, markup, en]);
          }
        }
      }

      // 1c. If target ends in する (e.g., 連絡する), inherit stem examples (e.g., 連絡)
      if ((tatoebaPool[surface]?.length || 0) < 2 && surface.endsWith('する') && hasKanji(surface.slice(0, -2))) {
        const stem = surface.slice(0, -2);
        const stemReading = surfaceReading.endsWith('する') ? surfaceReading.slice(0, -2) : '';
        for (const tuple of tatoebaPool[stem] || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          addExample(tatoebaPool, surface, tuple);
        }
        for (const { ja, en, surface: ojSurf } of ojExamplesByWord.get(stem) || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          const usedSurf = ojSurf || stem;
          const surfMarkup = buildStemMarkup(
            stem,
            stemReading || surfaceReading,
            usedSurf,
            furiganaByWordReading,
            furiganaByText
          );
          const markup = annotateSentence(ja, usedSurf, surfMarkup, furiganaByText);
          addExample(tatoebaPool, surface, [usedSurf, markup, en]);
        }
      }

      // 2. OpenJLPT reading-key kanji replacement (length >= 3)
      if ((tatoebaPool[surface]?.length || 0) < 2 && surfaceReading.length >= 3) {
        const surfaceMarkup = buildStemMarkup(
          surface,
          surfaceReading,
          surface,
          furiganaByWordReading,
          furiganaByText
        );
        for (const { ja, en } of ojExamplesByReading.get(surfaceReading) || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          if (surfaceReading === 'ごちそう' && ja.includes('ごちそうさま')) continue;
          if (!ja.includes(surfaceReading)) continue;
          const idx = ja.indexOf(surfaceReading);
          const replacedJa = ja.slice(0, idx) + surface + ja.slice(idx + surfaceReading.length);
          const markup = annotateSentence(replacedJa, surface, surfaceMarkup, furiganaByText);
          addExample(tatoebaPool, surface, [surface, markup, en]);
        }
      }

      // 3. Kana fallback from JMdict (uk-tagged sentences prioritized first, then other JMdict kana examples)
      if ((tatoebaPool[surface]?.length || 0) < 2) {
        const jmKanaList = (tatoebaKanaFallbackPool[surface] || []).slice().sort((a, b) => b[3] - a[3]);
        for (const [kanaSurf, markup, engSent] of jmKanaList) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          addExample(tatoebaPool, surface, [kanaSurf, markup, engSent]);
        }
      }

      // 4. Kana fallback from OpenJLPT (for this word's own JMdict/row or uk-tagged kana row)
      if ((tatoebaPool[surface]?.length || 0) < 2) {
        for (const { ja, en, surface: kanaSurf } of ojKanaExamplesByWord.get(surface) || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          const markup = annotateSentence(ja, kanaSurf, kanaSurf, furiganaByText);
          addExample(tatoebaPool, surface, [kanaSurf, markup, en]);
        }
      }
      if ((tatoebaPool[surface]?.length || 0) < 2 && (ukTargetWords.has(surface) || SKIP_KANA_TO_KANJI.has(surfaceReading))) {
        for (const { ja, en, surface: kanaSurf } of ojKanaExamplesByReading.get(surfaceReading) || []) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          const markup = annotateSentence(ja, kanaSurf, kanaSurf, furiganaByText);
          addExample(tatoebaPool, surface, [kanaSurf, markup, en]);
        }
      }

      // 5. Last-resort uk-tagged kana search across OpenJLPT sentences (length >= 3, boundary-checked)
      if ((tatoebaPool[surface]?.length || 0) < 2 && ukTargetWords.has(surface) && surfaceReading.length >= 3) {
        const boundaryRe = new RegExp(`(?:^|[^\\u3041-\\u3096ー])${escapeRegExp(surfaceReading)}(?:$|[^\\u3041-\\u3096ー])`);
        for (const { ja, en } of ojAllSentences) {
          if ((tatoebaPool[surface]?.length || 0) >= 2) break;
          if (!ja.includes(surfaceReading)) continue;
          if (!boundaryRe.test(ja)) continue;
          const markup = annotateSentence(ja, surfaceReading, surfaceReading, furiganaByText);
          addExample(tatoebaPool, surface, [surfaceReading, markup, en]);
        }
      }
    }

    // Include OpenJLPT sentences in the global real-sentence index for Pass 1 overlap matching
    for (const { ja, en } of ojAllSentences) {
      if (ja && en && !seenRealSentenceTexts.has(ja)) {
        seenRealSentenceTexts.add(ja);
        allRealSentences.push({ jpn: ja, eng: en });
      }
    }

    const isSafeOverlapAt = (word, sent, idx) => {
      const prev = idx > 0 ? sent[idx - 1] : '';
      const next = idx + word.length < sent.length ? sent[idx + word.length] : '';
      if (KANJI_REGEX.test(prev) || KANJI_REGEX.test(next)) return false;

      const wChars = Array.from(word);
      if (wChars.length === 1 && KANJI_REGEX.test(wChars[0])) {
        const prevOk =
          prev === '' ||
          !/[\u3041-\u3096\u30a1-\u30f6ー]/.test(prev) ||
          /[はがをにでとへもやかの]/.test(prev);
        const nextOk =
          next === '' ||
          !/[\u3041-\u3096\u30a1-\u30f6ー]/.test(next) ||
          /[はがをにでとへもやのだ]/.test(next);
        if (!prevOk || !nextOk) return false;
      }

      const lastChar = wChars[wChars.length - 1];
      if (!KANJI_REGEX.test(lastChar) && (lastChar === 'り' || lastChar === 'い')) {
        const tail = sent.slice(idx + word.length, idx + word.length + 2);
        if (/^(?:ます|まし|ませ|ない|なか|て|た)/.test(tail)) return false;
      }

      return true;
    };

    const buildOverlapBucketsByFirstChar = (filterFn) => {
      const map = new Map();
      for (const w of targetWordsNormal) {
        if (!hasKanji(w)) continue;
        if ((readingsSetByWord.get(w)?.size || 0) !== 1) continue;
        if (!filterFn(w)) continue;
        const first = Array.from(w)[0];
        if (!map.has(first)) map.set(first, []);
        map.get(first).push(w);
      }
      return map;
    };

    // Pass 1: Cross-sentence overlap in existing translated JMdict + OpenJLPT sentences (cap 3 per word)
    const pass1Buckets = buildOverlapBucketsByFirstChar((w) => (tatoebaPool[w]?.length || 0) < 3);
    if (pass1Buckets.size > 0) {
      for (const { jpn, eng } of allRealSentences) {
        if (jpn.length > 120) continue;
        const chars = Array.from(jpn);
        let offset = 0;
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const candidates = pass1Buckets.get(ch);
          if (candidates) {
            for (const w of candidates) {
              if ((tatoebaPool[w]?.length || 0) >= 3) continue;
              if (!jpn.startsWith(w, offset)) continue;
              if (!isSafeOverlapAt(w, jpn, offset)) continue;
              const wReading = readingByWord.get(w) || '';
              const surfMarkup = buildStemMarkup(w, wReading, w, furiganaByWordReading, furiganaByText);
              const markup = annotateSentence(jpn, w, surfMarkup, furiganaByText);
              addExample(tatoebaPool, w, [w, markup, eng]);
            }
          }
          offset += ch.length;
        }
      }
    }

    // Pass 1b: Scan allRealSentences for same-kanji okurigana sibling variants on <2-sentence words
    const okuriOverlapBuckets = new Map();
    for (const w of targetWordsNormal) {
      if ((tatoebaPool[w]?.length || 0) >= 2) continue;
      if ((readingsSetByWord.get(w)?.size || 0) !== 1) continue;
      const sibs = okuriSiblingsByWord.get(w);
      if (!sibs || sibs.size === 0) continue;
      for (const sib of sibs) {
        if (!hasKanji(sib)) continue;
        const first = Array.from(sib)[0];
        if (!okuriOverlapBuckets.has(first)) okuriOverlapBuckets.set(first, []);
        okuriOverlapBuckets.get(first).push({ targetW: w, sib });
      }
    }
    if (okuriOverlapBuckets.size > 0) {
      for (const { jpn, eng } of allRealSentences) {
        if (jpn.length > 120) continue;
        const chars = Array.from(jpn);
        let offset = 0;
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const entries = okuriOverlapBuckets.get(ch);
          if (entries) {
            for (const { targetW, sib } of entries) {
              if ((tatoebaPool[targetW]?.length || 0) >= 2) continue;
              if (!jpn.startsWith(sib, offset)) continue;
              if (!isSafeOverlapAt(sib, jpn, offset)) continue;
              const wReading = readingByWord.get(targetW) || '';
              const surfMarkup = buildStemMarkup(sib, wReading, sib, furiganaByWordReading, furiganaByText);
              const markup = annotateSentence(jpn, sib, surfMarkup, furiganaByText);
              addExample(tatoebaPool, targetW, [sib, markup, eng]);
            }
          }
          offset += ch.length;
        }
      }
    }

    // Pass 1c: Safe global kana fallback across allRealSentences for still-0-sentence words
    // Guards: reading length >= 3, non-kana/particle boundaries, AND (JMdict `uk` / skip-kana OR English gloss overlap)
    const isKanaChar = (c) => /[\u3041-\u3096\u30a1-\u30f6ー]/.test(c);
    const isSafeKanaAt = (kanaSurf, sent, idx) => {
      const prev = idx > 0 ? sent[idx - 1] : '';
      const next = idx + kanaSurf.length < sent.length ? sent[idx + kanaSurf.length] : '';
      const prevPrev = idx > 1 ? sent[idx - 2] : '';
      const prevOk =
        prev === '' ||
        !isKanaChar(prev) ||
        (['は', 'が', 'を', 'に', 'で', 'と', 'へ', 'も', 'の'].includes(prev) &&
          (prevPrev === '' || !isKanaChar(prevPrev)));
      if (!prevOk) return false;

      const nextOk =
        next === '' ||
        !isKanaChar(next) ||
        /[はがをにでとへもやのかだで]/.test(next);
      return nextOk;
    };

    const readingWordsCount = new Map();
    for (const w of targetWordsNormal) {
      for (const r of readingsSetByWord.get(w) || []) {
        readingWordsCount.set(r, (readingWordsCount.get(r) || 0) + 1);
      }
    }

    const safeKanaCandidates = [];
    for (const w of targetWordsNormal) {
      if ((tatoebaPool[w]?.length || 0) > 0) continue;
      const wReadings = Array.from(readingsSetByWord.get(w) || []);
      const isUkWord = ukTargetWords.has(w);

      for (const r of wReadings) {
        if (r.length < 3) continue;
        const isUniqueLongUk =
          (isUkWord || SKIP_KANA_TO_KANJI.has(r)) &&
          r.length >= 4 &&
          (readingWordsCount.get(r) || 0) === 1;
        const jmWord = jmdictByWordReading.get(`${w}・${r}`) || jmdictByWord.get(w);
        const jmAllGlosses = jmWord
          ? (jmWord.sense || []).flatMap((s) => (s.gloss || []).map((g) => g.text)).join(' ')
          : '';
        const combinedGloss = `${glossByWord.get(w) || ''} ${jmAllGlosses}`;
        const glossTokens = extractAlphaWords(combinedGloss);
        if (!isUniqueLongUk && glossTokens.length === 0) continue;
        safeKanaCandidates.push({
          w,
          r,
          isUniqueLongUk,
          glossTokens: new Set(glossTokens),
        });
      }
    }

    if (safeKanaCandidates.length > 0) {
      const kanaBucketsByFirst = new Map();
      for (const item of safeKanaCandidates) {
        const first = Array.from(item.r)[0];
        if (!kanaBucketsByFirst.has(first)) kanaBucketsByFirst.set(first, []);
        kanaBucketsByFirst.get(first).push(item);
      }

      for (const { jpn, eng } of allRealSentences) {
        if (jpn.length > 120) continue;
        const engTokens = new Set(extractAlphaWords(eng));
        const chars = Array.from(jpn);
        let offset = 0;
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const cands = kanaBucketsByFirst.get(ch);
          if (cands) {
            for (const item of cands) {
              if ((tatoebaPool[item.w]?.length || 0) >= 2) continue;
              const matchesGloss =
                item.glossTokens.size > 0 &&
                Array.from(item.glossTokens).some((gt) => engTokens.has(gt));
              if (!matchesGloss && !item.isUniqueLongUk) continue;

              let matchedKanaSurf = null;
              if (jpn.startsWith(item.r, offset) && isSafeKanaAt(item.r, jpn, offset)) {
                matchedKanaSurf = item.r;
              } else if (matchesGloss && (item.w.endsWith('る') || item.w.endsWith('う') || item.w.endsWith('く') || item.w.endsWith('ぐ') || item.w.endsWith('す') || item.w.endsWith('つ') || item.w.endsWith('ぬ') || item.w.endsWith('ぶ') || item.w.endsWith('む') || item.w.endsWith('い'))) {
                const conj = findConjugatedSurface(item.r, item.r, jpn.slice(offset, offset + item.r.length + 6));
                if (conj && jpn.startsWith(conj, offset) && isSafeKanaAt(conj, jpn, offset)) {
                  matchedKanaSurf = conj;
                }
              }
              if (!matchedKanaSurf) continue;

              const markup = annotateSentence(jpn, matchedKanaSurf, matchedKanaSurf, furiganaByText);
              addExample(tatoebaPool, item.w, [matchedKanaSurf, markup, eng]);
            }
          }
          offset += ch.length;
        }
      }
    }

    // Load pre-bundled Nadeshiko & ImmersionKit pools so Wikipedia/Tatoeba/Wiktionary backfills know true existing coverage
    const existingNadeshikoStr = fs.existsSync(path.join(DATA_DIR, 'nadeshikoPool.json'))
      ? fs.readFileSync(path.join(DATA_DIR, 'nadeshikoPool.json'), 'utf-8')
      : '{}';
    const existingImmersionStr = fs.existsSync(path.join(DATA_DIR, 'immersionKitPool.json'))
      ? fs.readFileSync(path.join(DATA_DIR, 'immersionKitPool.json'), 'utf-8')
      : '{}';
    const existingNadeshikoObj = JSON.parse(existingNadeshikoStr || '{}');
    const existingImmersionObj = JSON.parse(existingImmersionStr || '{}');

    const extraCountByWord = new Map();
    for (const [k, arr] of Object.entries(existingNadeshikoObj)) {
      const w = k.split('・')[0];
      extraCountByWord.set(w, (extraCountByWord.get(w) || 0) + (Array.isArray(arr) ? arr.length : 0));
    }
    for (const [k, arr] of Object.entries(existingImmersionObj)) {
      const w = k.split('・')[0];
      extraCountByWord.set(w, (extraCountByWord.get(w) || 0) + (Array.isArray(arr) ? arr.length : 0));
    }

    // 7b. Step 3: Batched Japanese Wikipedia excerpts (place names + remaining <2-real kanji nouns/vocab)
    const wikiPlacePool = {};

    const activePlaces = PLACE_WIKI_PAGES.filter(
      ([w]) =>
        targetWordsNormal.has(w) &&
        hasKanji(w) &&
        (tatoebaPool[w]?.length || 0) + (extraCountByWord.get(w) || 0) < 2
    );

    const wikiExtractCache = new Map();
    const getExtractCached = async (title) => {
      if (wikiExtractCache.has(title)) return wikiExtractCache.get(title);
      const ext = await fetchWikipediaExtract(title).catch(() => '');
      wikiExtractCache.set(title, ext);
      return ext;
    };

    for (let i = 0; i < activePlaces.length; i += 3) {
      const chunk = activePlaces.slice(i, i + 3);
      await Promise.all(
        chunk.map(async ([vocabWord, titles]) => {
          const collected = [];
          const seenSents = new Set();
          for (const title of titles) {
            if (collected.length >= 3) break;
            const ext = await getExtractCached(title);
            for (const sent of extractWikiSentencesForPlace(ext, vocabWord)) {
              if (!seenSents.has(sent)) {
                seenSents.add(sent);
                collected.push(sent);
                if (collected.length >= 3) break;
              }
            }
          }
          if (collected.length > 0) {
            const vocabReading = readingByWord.get(vocabWord) || '';
            const rawGloss = (glossByWord.get(vocabWord) || vocabWord).replace(/\s*\([^)]*\)/g, '').trim() || vocabWord;
            const surfMarkup = buildStemMarkup(
              vocabWord,
              vocabReading,
              vocabWord,
              furiganaByWordReading,
              furiganaByText
            );
            wikiPlacePool[vocabWord] = collected.map((sent) => [
              vocabWord,
              annotateSentence(sent, vocabWord, surfMarkup, furiganaByText),
              rawGloss,
            ]);
          }
        })
      );
      if (i + 3 < activePlaces.length) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    // Batch-fetch Japanese Wikipedia lead extracts (exintro=1, exlimit=20) for remaining <2-real kanji words
    const wikiNounGapWords = [];
    for (const w of targetWordsNormal) {
      if (!hasKanji(w)) continue;
      if (wikiPlacePool[w]?.length) continue;
      const curCount = (tatoebaPool[w]?.length || 0) + (extraCountByWord.get(w) || 0);
      if (curCount >= 2) continue;
      wikiNounGapWords.push(w);
    }

    console.log(`[kotonoha] Step 7b: Fetching batched Wikipedia leads (${wikiNounGapWords.length} targets)...`);
    for (let i = 0; i < wikiNounGapWords.length; i += 20) {
      const chunk = wikiNounGapWords.slice(i, i + 20);
      const url =
        'https://ja.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&exlimit=20&explaintext=1&redirects=1&format=json&titles=' +
        encodeURIComponent(chunk.join('|'));
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'KotonohaFlashcards/1.0 (https://kotonoha-flashcards.example; educational)',
          },
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const data = await res.json();
          const redirFromByTo = new Map();
          for (const r of data.query?.redirects || []) {
            if (!redirFromByTo.has(r.to)) redirFromByTo.set(r.to, []);
            redirFromByTo.get(r.to).push(r.from);
          }
          for (const page of Object.values(data.query?.pages || {})) {
            if (page.missing || !page.extract) continue;
            if (!wikiExtractCache.has(page.title)) {
              wikiExtractCache.set(page.title, page.extract);
            }
            const candidates = [page.title, ...(redirFromByTo.get(page.title) || [])];
            for (const vocabWord of candidates) {
              if (!targetWordsNormal.has(vocabWord) || wikiPlacePool[vocabWord]?.length) continue;
              const extracted = extractWikiSentencesForPlace(page.extract, vocabWord);
              if (extracted.length > 0) {
                const vocabReading = readingByWord.get(vocabWord) || '';
                const rawGloss = (glossByWord.get(vocabWord) || vocabWord).replace(/\s*\([^)]*\)/g, '').trim() || vocabWord;
                const surfMarkup = buildStemMarkup(
                  vocabWord,
                  vocabReading,
                  vocabWord,
                  furiganaByWordReading,
                  furiganaByText
                );
                wikiPlacePool[vocabWord] = extracted.slice(0, 3).map((sent) => [
                  vocabWord,
                  annotateSentence(sent, vocabWord, surfMarkup, furiganaByText),
                  rawGloss,
                ]);
              }
            }
          }
        }
      } catch {
        // Continue gracefully if Wikipedia batch request fails
      }
      if (i + 20 < wikiNounGapWords.length) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    // Also ensure all primary Wikipedia pages in PLACE_WIKI_PAGES are cached for Pass 2 overlap
    const remainingWikiTitles = Array.from(
      new Set(
        PLACE_WIKI_PAGES.map(([, titles]) => titles[0]).filter((t) => !wikiExtractCache.has(t))
      )
    );
    for (let i = 0; i < remainingWikiTitles.length; i += 6) {
      await Promise.all(remainingWikiTitles.slice(i, i + 6).map((t) => getExtractCached(t)));
      if (i + 6 < remainingWikiTitles.length) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    // Pass 2: Cross-sentence overlap in all already-fetched Wikipedia extracts for remaining <2-sentence words
    const wikiOverlapSentences = [];
    const seenWikiSent = new Set();
    for (const ext of wikiExtractCache.values()) {
      if (!ext) continue;
      const cleaned = ext.replace(/^=+[^=]+=+\s*$/gm, '\n').replace(/\n+/g, '\n');
      if (/曖昧さ回避のためのページ|以下のいずれかを指す/.test(cleaned)) continue;
      for (const para of cleaned.split('\n')) {
        const line = para.trim();
        if (!line || line.length < 14) continue;
        for (const rawS of line.split(/(?<=。)/)) {
          if (rawS.includes(' - ')) continue;
          const s = cleanWikiSentence(rawS);
          if (
            !s ||
            !s.endsWith('。') ||
            s.length < 14 ||
            s.length > 90 ||
            seenWikiSent.has(s) ||
            /[=＝「『（）()【】]/.test(s) ||
            /曖昧さ回避|リダイレクト|参照|一覧|出典|ISBN|以下の|下記|次のような|次の通り|から構成される|などとも呼ばれる|人名|名字|姓の一つ/.test(s) ||
            /^[0-9０-９]{4}年/.test(s)
          ) {
            continue;
          }
          seenWikiSent.add(s);
          wikiOverlapSentences.push(s);
        }
      }
    }

    const pass2Buckets = buildOverlapBucketsByFirstChar(
      (w) => (tatoebaPool[w]?.length || 0) + (extraCountByWord.get(w) || 0) + (wikiPlacePool[w]?.length || 0) < 2
    );
    if (pass2Buckets.size > 0) {
      for (const sent of wikiOverlapSentences) {
        const chars = Array.from(sent);
        let offset = 0;
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const candidates = pass2Buckets.get(ch);
          if (candidates) {
            for (const w of candidates) {
              const curTotal =
                (tatoebaPool[w]?.length || 0) +
                (extraCountByWord.get(w) || 0) +
                (wikiPlacePool[w]?.length || 0);
              if (curTotal >= 2) continue;
              if (!sent.startsWith(w, offset)) continue;
              if (!isSafeOverlapAt(w, sent, offset)) continue;
              const wReading = readingByWord.get(w) || '';
              const rawGloss = (glossByWord.get(w) || w).replace(/\s*\([^)]*\)/g, '').trim() || w;
              const surfMarkup = buildStemMarkup(w, wReading, w, furiganaByWordReading, furiganaByText);
              const markup = annotateSentence(sent, w, surfMarkup, furiganaByText);
              addExample(wikiPlacePool, w, [w, markup, rawGloss]);
            }
          }
          offset += ch.length;
        }
      }
    }
    console.log(`[kotonoha] Step 7b done: ${Object.keys(wikiPlacePool).length} Wikipedia pools.`);

    // 7c. Step 2: Full Tatoeba JP-EN exports + Kaikki Japanese Wiktionary JSONL backfill
    console.log('[kotonoha] Step 7c: Indexing full Tatoeba + Kaikki Wiktionary...');
    const wiktionaryPool = {};
    const tmpSourcesDir = path.join(os.tmpdir(), 'kotonoha_sentence_sources');
    const altSourcesDir = '/tmp/sentence_sources';
    const cacheDir = fs.existsSync(altSourcesDir) ? altSourcesDir : tmpSourcesDir;
    fs.mkdirSync(cacheDir, { recursive: true });

    const isCleanExamplePair = (jpn, eng) => {
      if (!jpn || !eng) return false;
      if (jpn.length < 5 || jpn.length > 105) return false;
      if (/\uFFFD/.test(jpn) || /\uFFFD/.test(eng)) return false;
      return true;
    };

    const SURU_SUFFIX_RE = /^(?:する|して|した|したり|したら|します|しました|しません|しない|しなかった|できる|でき|され|し)/;
    const isConjugatableWord = (w) =>
      hasKanji(w) &&
      (w.endsWith('する') ||
        w.endsWith('る') ||
        w.endsWith('う') ||
        w.endsWith('く') ||
        w.endsWith('ぐ') ||
        w.endsWith('す') ||
        w.endsWith('つ') ||
        w.endsWith('ぬ') ||
        w.endsWith('ぶ') ||
        w.endsWith('む') ||
        w.endsWith('い'));

    const conjugatableTargets = [];
    for (const w of targetWordsNormal) {
      if (isConjugatableWord(w)) conjugatableTargets.push(w);
    }

    const buildActiveBuckets = (poolObj, maxPerWord, wordFilterFn = null, yojiPoolObj = yojiTatoebaPool, yojiFilterFn = null) => {
      const exactBuckets = new Map();
      const conjBuckets = new Map();
      const yojiBuckets = new Map();

      for (const w of targetWordsNormal) {
        if (!hasKanji(w)) continue;
        if ((poolObj[w]?.length || 0) >= maxPerWord) continue;
        if (wordFilterFn && !wordFilterFn(w)) continue;
        const first = Array.from(w)[0];
        if (!exactBuckets.has(first)) exactBuckets.set(first, []);
        exactBuckets.get(first).push(w);
      }
      for (const w of conjugatableTargets) {
        if ((poolObj[w]?.length || 0) >= maxPerWord) continue;
        if (wordFilterFn && !wordFilterFn(w)) continue;
        const firstKanji = Array.from(w).find((c) => KANJI_REGEX.test(c));
        if (!firstKanji) continue;
        const stem = w.endsWith('する') ? w.slice(0, -2) : Array.from(w).slice(0, -1).join('');
        if (!stem) continue;
        if (!conjBuckets.has(firstKanji)) conjBuckets.set(firstKanji, []);
        conjBuckets.get(firstKanji).push({ w, stem, isSuru: w.endsWith('する') });
      }
      for (const yw of targetWordsYoji) {
        if ((yojiPoolObj[yw]?.length || 0) >= 3) continue;
        if (yojiFilterFn && !yojiFilterFn(yw)) continue;
        const first = Array.from(yw)[0];
        if (!yojiBuckets.has(first)) yojiBuckets.set(first, []);
        yojiBuckets.get(first).push(yw);
      }

      return { exactBuckets, conjBuckets, yojiBuckets };
    };

    const indexCorpusSentence = (poolObj, buckets, jpn, eng, localRubyMap, maxPerWord = 3, entryWord = '', yojiPoolObj = yojiTatoebaPool) => {
      if (!isCleanExamplePair(jpn, eng)) return;
      const chars = Array.from(jpn);
      let offset = 0;

      // Direct Wiktionary entry word match (including conjugated verbs/adjectives)
      if (entryWord && targetWordsNormal.has(entryWord) && hasKanji(entryWord)) {
        if ((poolObj[entryWord]?.length || 0) < maxPerWord) {
          const r = readingByWord.get(entryWord) || '';
          const usedSurf = jpn.includes(entryWord)
            ? entryWord
            : findConjugatedSurface(entryWord, r, jpn);
          if (usedSurf && jpn.includes(usedSurf)) {
            const surfMarkup = buildStemMarkup(entryWord, r, usedSurf, furiganaByWordReading, furiganaByText);
            const markup = annotateSentence(jpn, usedSurf, surfMarkup, furiganaByText, localRubyMap);
            addExample(poolObj, entryWord, [usedSurf, markup, eng]);
          }
        }
      }

      const { exactBuckets, conjBuckets, yojiBuckets } = buckets;

      for (let ci = 0; ci < chars.length; ci++) {
        const ch = chars[ci];

        // Exact kanji word overlap match (swap-pop once full)
        const exactArr = exactBuckets.get(ch);
        if (exactArr && exactArr.length > 0) {
          for (let i = 0; i < exactArr.length; ) {
            const w = exactArr[i];
            if ((poolObj[w]?.length || 0) >= maxPerWord) {
              exactArr[i] = exactArr[exactArr.length - 1];
              exactArr.pop();
              continue;
            }
            if (jpn.startsWith(w, offset) && isSafeOverlapAt(w, jpn, offset)) {
              const r = readingByWord.get(w) || '';
              const surfMarkup = buildStemMarkup(w, r, w, furiganaByWordReading, furiganaByText);
              const markup = annotateSentence(jpn, w, surfMarkup, furiganaByText, localRubyMap);
              addExample(poolObj, w, [w, markup, eng]);
              if ((poolObj[w]?.length || 0) >= maxPerWord) {
                exactArr[i] = exactArr[exactArr.length - 1];
                exactArr.pop();
                continue;
              }
            }
            i++;
          }
        }

        // Conjugated verb / adjective / suru-verb match (swap-pop once full)
        const conjArr = conjBuckets.get(ch);
        if (conjArr && conjArr.length > 0) {
          for (let i = 0; i < conjArr.length; ) {
            const entry = conjArr[i];
            const w = entry.w;
            if ((poolObj[w]?.length || 0) >= maxPerWord) {
              conjArr[i] = conjArr[conjArr.length - 1];
              conjArr.pop();
              continue;
            }
            if (jpn.startsWith(entry.stem, offset)) {
              const r = readingByWord.get(w) || '';
              let conj = null;
              if (entry.isSuru) {
                const m = SURU_SUFFIX_RE.exec(jpn.slice(offset + entry.stem.length));
                conj = m ? entry.stem + m[0] : null;
              } else {
                conj = findConjugatedSurface(w, r, jpn.slice(offset, offset + w.length + 6));
                if (conj && !jpn.startsWith(conj, offset)) conj = null;
              }
              if (conj && isSafeOverlapAt(conj, jpn, offset)) {
                const surfMarkup = buildStemMarkup(w, r, conj, furiganaByWordReading, furiganaByText);
                const markup = annotateSentence(jpn, conj, surfMarkup, furiganaByText, localRubyMap);
                addExample(poolObj, w, [conj, markup, eng]);
                if ((poolObj[w]?.length || 0) >= maxPerWord) {
                  conjArr[i] = conjArr[conjArr.length - 1];
                  conjArr.pop();
                  continue;
                }
              }
            }
            i++;
          }
        }

        // Yojijukugo match (swap-pop once full)
        const yojiArr = yojiBuckets.get(ch);
        if (yojiArr && yojiArr.length > 0) {
          for (let i = 0; i < yojiArr.length; ) {
            const yw = yojiArr[i];
            if ((yojiPoolObj[yw]?.length || 0) >= 3) {
              yojiArr[i] = yojiArr[yojiArr.length - 1];
              yojiArr.pop();
              continue;
            }
            if (jpn.startsWith(yw, offset)) {
              const yr = readingByWord.get(yw) || '';
              const surfMarkup = buildStemMarkup(yw, yr, yw, furiganaByWordReading, furiganaByText);
              const markup = annotateSentence(jpn, yw, surfMarkup, furiganaByText, localRubyMap);
              addExample(yojiPoolObj, yw, [yw, markup, eng]);
              if ((yojiPoolObj[yw]?.length || 0) >= 3) {
                yojiArr[i] = yojiArr[yojiArr.length - 1];
                yojiArr.pop();
                continue;
              }
            }
            i++;
          }
        }

        offset += ch.length;
      }
    };

    // 7c-1. Full Tatoeba JP-EN exports (downloads.tatoeba.org)
    try {
      const linksBz = path.join(cacheDir, 'links.tsv.bz2');
      const jpnBz = path.join(cacheDir, 'jpn.tsv.bz2');
      const engBz = path.join(cacheDir, 'eng.tsv.bz2');
      const tatPairsJsonl = path.join(cacheDir, 'tat_pairs.jsonl');

      if (!fs.existsSync(tatPairsJsonl)) {
        const downloads = [
          [linksBz, 'https://downloads.tatoeba.org/exports/per_language/jpn/jpn-eng_links.tsv.bz2'],
          [jpnBz, 'https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2'],
          [engBz, 'https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2'],
        ];
        for (const [dest, url] of downloads) {
          if (!fs.existsSync(dest)) {
            const buf = await fetchBuffer(url);
            fs.writeFileSync(dest, buf);
          }
        }
        execFileSync('python3', [
          '-c',
          `import bz2, json\nlinks, eng_ids = {}, set()\nwith bz2.open(${JSON.stringify(linksBz)}, 'rt', encoding='utf-8') as f:\n  for l in f:\n    p = l.rstrip('\\n').split('\\t')\n    if len(p)>=2 and p[0] not in links:\n      links[p[0]] = p[1]; eng_ids.add(p[1])\neng_map = {}\nwith bz2.open(${JSON.stringify(engBz)}, 'rt', encoding='utf-8') as f:\n  for l in f:\n    p = l.rstrip('\\n').split('\\t')\n    if len(p)>=3 and p[0] in eng_ids:\n      eng_map[p[0]] = p[2]\nwith bz2.open(${JSON.stringify(jpnBz)}, 'rt', encoding='utf-8') as jf, open(${JSON.stringify(tatPairsJsonl)}, 'w', encoding='utf-8') as out:\n  for l in jf:\n    p = l.rstrip('\\n').split('\\t')\n    if len(p)>=3:\n      e = eng_map.get(links.get(p[0], ''))\n      if e:\n        out.write(json.dumps({'jpn': p[2], 'eng': e}, ensure_ascii=False)+'\\n')\n`,
        ]);
      }

      if (fs.existsSync(tatPairsJsonl)) {
        const tatBuckets = buildActiveBuckets(tatoebaPool, 3);
        const lines = fs.readFileSync(tatPairsJsonl, 'utf8').split('\n');
        for (const line of lines) {
          if (!line) continue;
          const { jpn, eng } = JSON.parse(line);
          indexCorpusSentence(tatoebaPool, tatBuckets, jpn, eng, null, 3);
        }
      }
      console.log(`[kotonoha] Step 7c-1 done: ${Object.keys(tatoebaPool).length} Tatoeba pools, ${Object.keys(yojiTatoebaPool).length} Yoji pools.`);
    } catch (err) {
      console.warn('[kotonoha] Full Tatoeba export step skipped:', err?.message || err);
    }

    // 7c-2. Kaikki Japanese Wiktionary JSONL (kaikki.org)
    try {
      const kaikkiJsonl = path.join(cacheDir, 'kaikki_ja.jsonl');
      const kaikkiExamplesJsonl = path.join(cacheDir, 'kaikki_examples.jsonl');
      if (!fs.existsSync(kaikkiExamplesJsonl)) {
        if (!fs.existsSync(kaikkiJsonl)) {
          const buf = await fetchBuffer('https://kaikki.org/dictionary/Japanese/kaikki.org-dictionary-Japanese.jsonl');
          fs.writeFileSync(kaikkiJsonl, buf);
        }
        execFileSync('python3', [
          '-c',
          `import json\nseen = set()\nwith open(${JSON.stringify(kaikkiJsonl)}, 'r', encoding='utf-8') as kf, open(${JSON.stringify(kaikkiExamplesJsonl)}, 'w', encoding='utf-8') as out:\n  for l in kf:\n    try: o = json.loads(l)\n    except: continue\n    w = o.get('word', '')\n    for s in o.get('senses', []):\n      for ex in s.get('examples', []):\n        j = (ex.get('text') or '').strip()\n        e = (ex.get('english') or ex.get('translation') or '').strip()\n        if not j or not e or len(j) < 5 or len(j) > 110 or j in seen: continue\n        seen.add(j)\n        out.write(json.dumps({'word': w, 'jpn': j, 'eng': e, 'ruby': ex.get('ruby') or []}, ensure_ascii=False)+'\\n')\n`,
        ]);
      }

      if (fs.existsSync(kaikkiExamplesJsonl)) {
        const wikiBuckets = buildActiveBuckets(wiktionaryPool, 3);
        const lines = fs.readFileSync(kaikkiExamplesJsonl, 'utf8').split('\n');
        for (const line of lines) {
          if (!line) continue;
          const { word, jpn, eng, ruby } = JSON.parse(line);
          let localRuby = null;
          if (Array.isArray(ruby) && ruby.length > 0) {
            localRuby = new Map();
            for (const pair of ruby) {
              if (Array.isArray(pair) && pair.length >= 2 && hasKanji(pair[0]) && pair[1]) {
                localRuby.set(pair[0], `[${pair[0]}|${katakanaToHiragana(String(pair[1]))}]`);
              }
            }
          }
          indexCorpusSentence(wiktionaryPool, wikiBuckets, jpn, eng, localRuby, 3, word);
        }
      }
      console.log(`[kotonoha] Step 7c-2 done: ${Object.keys(wiktionaryPool).length} Wiktionary pools, ${Object.keys(yojiTatoebaPool).length} Yoji pools.`);
    } catch (err) {
      console.warn('[kotonoha] Kaikki Wiktionary step skipped:', err?.message || err);
    }

    // Helper to validate & clean parallel JP-EN lines (TED2020 & KFTT)
    const cleanParallelPair = (jpnRaw, engRaw) => {
      if (!jpnRaw || !engRaw) return null;
      const jpn = jpnRaw.trim().replace(/[（(][ぁ-んァ-ヶー・\s]{1,12}[）)]/g, '');
      const eng = engRaw.trim();
      if (jpn.length < 8 || jpn.length > 105 || eng.length < 6 || eng.length > 260) return null;
      if (/\uFFFD/.test(jpn) || /\uFFFD/.test(eng)) return null;
      if (/(?:--|[（）()【】=＝■◆※｜]|ISBN|ISSN|http)/.test(jpn)) return null;
      if (!/(?:。|！|？)$/.test(jpn)) return null;
      if (!hasBalancedQuotes(jpn)) return null;
      return { jpn, eng };
    };

    const tedPool = {};
    const kfttPool = {};

    // 7c-3. OPUS TED2020 JP-EN corpus (spoken/natural bilingual sentences for <4-real vocab & <3 Yoji)
    try {
      const tedZip = path.join(cacheDir, 'ted2020.zip');
      const tedJa = path.join(cacheDir, 'TED2020.en-ja.ja');
      const tedEn = path.join(cacheDir, 'TED2020.en-ja.en');
      if (!fs.existsSync(tedJa) || !fs.existsSync(tedEn)) {
        if (!fs.existsSync(tedZip)) {
          const buf = await fetchBuffer('https://object.pouta.csc.fi/OPUS-TED2020/v1/moses/en-ja.txt.zip');
          fs.writeFileSync(tedZip, buf);
        }
        execFileSync('unzip', ['-oq', tedZip, 'TED2020.en-ja.ja', 'TED2020.en-ja.en', '-d', cacheDir]);
      }

      if (fs.existsSync(tedJa) && fs.existsSync(tedEn)) {
        const tedBuckets = buildActiveBuckets(
          tedPool,
          3,
          (w) =>
            (tatoebaPool[w]?.length || 0) +
              (wiktionaryPool[w]?.length || 0) +
              (extraCountByWord.get(w) || 0) <
            4,
          tedPool,
          (yw) => (yojiTatoebaPool[yw]?.length || 0) < 3
        );
        const jaLines = fs.readFileSync(tedJa, 'utf8').split('\n');
        const enLines = fs.readFileSync(tedEn, 'utf8').split('\n');
        const len = Math.min(jaLines.length, enLines.length);
        for (let idx = 0; idx < len; idx++) {
          const pair = cleanParallelPair(jaLines[idx], enLines[idx]);
          if (!pair) continue;
          indexCorpusSentence(tedPool, tedBuckets, pair.jpn, pair.eng, null, 3, '', tedPool);
        }
      }
      console.log(`[kotonoha] Step 7c-3 done: ${Object.keys(tedPool).length} TED2020 pools.`);
    } catch (err) {
      console.warn('[kotonoha] TED2020 step skipped:', err?.message || err);
    }

    // 7c-4. KFTT (Kyoto Free Translation Task — Kyoto Wikipedia JP-EN for <4-real vocab & <3 Yoji)
    try {
      const kfttTgz = path.join(cacheDir, 'kftt.tar.gz');
      const kfttOrigDir = path.join(cacheDir, 'kftt-data-1.0', 'data', 'orig');
      if (!fs.existsSync(path.join(kfttOrigDir, 'kyoto-train.ja'))) {
        if (!fs.existsSync(kfttTgz)) {
          const buf = await fetchBuffer('https://www.phontron.com/kftt/download/kftt-data-1.0.tar.gz');
          fs.writeFileSync(kfttTgz, buf);
        }
        execFileSync('tar', ['-xzf', kfttTgz, '-C', cacheDir]);
      }

      if (fs.existsSync(path.join(kfttOrigDir, 'kyoto-train.ja'))) {
        const kfttBuckets = buildActiveBuckets(
          kfttPool,
          3,
          (w) =>
            (tatoebaPool[w]?.length || 0) +
              (wiktionaryPool[w]?.length || 0) +
              (tedPool[w]?.length || 0) +
              (extraCountByWord.get(w) || 0) <
            4,
          kfttPool,
          (yw) => (yojiTatoebaPool[yw]?.length || 0) + (tedPool[yw]?.length || 0) < 3
        );
        for (const split of ['train', 'dev', 'tune', 'test']) {
          const jf = path.join(kfttOrigDir, `kyoto-${split}.ja`);
          const ef = path.join(kfttOrigDir, `kyoto-${split}.en`);
          if (!fs.existsSync(jf) || !fs.existsSync(ef)) continue;
          const jaLines = fs.readFileSync(jf, 'utf8').split('\n');
          const enLines = fs.readFileSync(ef, 'utf8').split('\n');
          const len = Math.min(jaLines.length, enLines.length);
          for (let idx = 0; idx < len; idx++) {
            const pair = cleanParallelPair(jaLines[idx], enLines[idx]);
            if (!pair) continue;
            indexCorpusSentence(kfttPool, kfttBuckets, pair.jpn, pair.eng, null, 3, '', kfttPool);
          }
        }
      }
      console.log(`[kotonoha] Step 7c-4 done: ${Object.keys(kfttPool).length} KFTT pools.`);
    } catch (err) {
      console.warn('[kotonoha] KFTT step skipped:', err?.message || err);
    }

    // Inherit any newly gained sibling / suru-stem examples into still-thin targets across pools
    const inheritForPool = (poolObj) => {
      for (const surface of targetWordsNormal) {
        if ((poolObj[surface]?.length || 0) >= 2) continue;
        for (const sib of okuriSiblingsByWord.get(surface) || []) {
          for (const tuple of poolObj[sib] || []) {
            if ((poolObj[surface]?.length || 0) >= 2) break;
            addExample(poolObj, surface, tuple);
          }
        }
        if ((poolObj[surface]?.length || 0) < 2 && surface.endsWith('する') && hasKanji(surface.slice(0, -2))) {
          const stem = surface.slice(0, -2);
          for (const tuple of poolObj[stem] || []) {
            if ((poolObj[surface]?.length || 0) >= 2) break;
            addExample(poolObj, surface, tuple);
          }
        }
      }
    };
    inheritForPool(tatoebaPool);
    inheritForPool(wiktionaryPool);
    inheritForPool(tedPool);
    inheritForPool(kfttPool);

    // 7d. Targeted ImmersionKit v2 backfill ONLY for words still at 0 real sentences across all pools
    const ikCacheFile = path.join(cacheDir, 'immersion_v2_cache.json');
    let ikCache = {};
    if (fs.existsSync(ikCacheFile)) {
      try {
        ikCache = JSON.parse(fs.readFileSync(ikCacheFile, 'utf8'));
      } catch {
        ikCache = {};
      }
    }

    const totalRealForWord = (w) =>
      (tatoebaPool[w]?.length || 0) +
      (extraCountByWord.get(w) || 0) +
      (wiktionaryPool[w]?.length || 0) +
      (tedPool[w]?.length || 0) +
      (kfttPool[w]?.length || 0) +
      (wikiPlacePool[w]?.length || 0);

    const wkWordSet = new Set(wkBunproVocab.map((v) => v.w));
    const remainingZeroWords = [];
    for (const w of targetWordsNormal) {
      if (!hasKanji(w)) continue;
      if (totalRealForWord(w) === 0) remainingZeroWords.push(w);
    }
    remainingZeroWords.sort(
      (a, b) => Number(wkWordSet.has(b)) - Number(wkWordSet.has(a)) || a.length - b.length
    );

    const cleanIkText = (raw) =>
      (raw || '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/《[^》]*》/g, '')
        .replace(/[（(][^）)]*[）)]/g, '')
        .replace(/\s+/g, '')
        .trim();

    if (remainingZeroWords.length > 0) {
      console.log(`[kotonoha] Step 7d: Querying ImmersionKit v2 for ${Math.min(remainingZeroWords.length, 90)} of ${remainingZeroWords.length} remaining zero-real words...`);
      let fetchedCount = 0;
      for (const w of remainingZeroWords.slice(0, 90)) {
        let examples = ikCache[w];
        if (!examples) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const url = 'https://apiv2.immersionkit.com/search?q=' + encodeURIComponent(w);
              const res = await fetch(url, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
                signal: AbortSignal.timeout(8000),
              });
              if (res.status === 429) {
                await new Promise((r) => setTimeout(r, 3500));
                continue;
              }
              if (res.ok) {
                const json = await res.json();
                examples = (json.examples || [])
                  .slice(0, 10)
                  .map((ex) => ({
                    sentence: ex.sentence || '',
                    translation: (ex.translation || '').replace(/<br\s*\/?>/gi, ' ').trim(),
                  }));
                ikCache[w] = examples;
                fetchedCount++;
                if (fetchedCount % 10 === 0) {
                  try {
                    fs.writeFileSync(ikCacheFile, JSON.stringify(ikCache));
                  } catch {
                    // Ignore intermediate cache write errors
                  }
                }
              }
              break;
            } catch {
              break;
            }
          }
          await new Promise((r) => setTimeout(r, 1200));
        }

        if (!Array.isArray(examples) || examples.length === 0) continue;
        const wrList = [...wkBunproVocab, ...bunproExtraVocab, ...joyoVocab].filter((v) => v.w === w);
        const wReading = readingByWord.get(w) || '';

        for (const ex of examples) {
          const sent = cleanIkText(ex.sentence);
          const eng = (ex.translation || '').trim();
          if (!sent || !eng || sent.length < 4 || sent.length > 105) continue;

          let matchedSurf = null;
          const idx = sent.indexOf(w);
          if (idx >= 0 && isSafeOverlapAt(w, sent, idx)) {
            matchedSurf = w;
          } else {
            const conj = findConjugatedSurface(w, wReading, sent);
            if (conj) {
              const cIdx = sent.indexOf(conj);
              if (cIdx >= 0 && isSafeOverlapAt(conj, sent, cIdx)) {
                matchedSurf = conj;
              }
            }
          }
          if (!matchedSurf) continue;

          for (const v of wrList) {
            const key = `${v.w}・${v.r}`;
            const surfMarkup = buildStemMarkup(v.w, v.r, matchedSurf, furiganaByWordReading, furiganaByText);
            const markup = annotateSentence(sent, matchedSurf, surfMarkup, furiganaByText);
            addExample(existingImmersionObj, key, [matchedSurf, markup, eng]);
          }
        }
      }
      if (fetchedCount > 0) {
        try {
          fs.writeFileSync(ikCacheFile, JSON.stringify(ikCache));
        } catch {
          // Ignore cache write errors
        }
      }
    }

    const updatedImmersionStr = JSON.stringify(existingImmersionObj);

    // 8. KanjiVG strokes
    const usedKanjiSet = new Set(Object.keys(wkKanjiOut));
    for (const list of [wkBunproVocab, bunproExtraVocab, yojiVocab, joyoVocab]) {
      for (const item of list) {
        for (const ch of Array.from(item.w)) {
          if (KANJI_REGEX.test(ch)) usedKanjiSet.add(ch);
        }
      }
    }

    const neededHexMap = new Map();
    for (const ch of usedKanjiSet) {
      neededHexMap.set(ch.codePointAt(0).toString(16).padStart(5, '0'), ch);
    }

    const svgByHex = extractZipSvgMap(kvgZip, new Set(neededHexMap.keys()));
    const strokesOut = {};
    const pathRe = /<path[^>]*\bd="([^"]+)"/g;
    const numRe = /<text[^>]*transform="matrix\(1 0 0 1 ([\d.-]+) ([\d.-]+)\)"[^>]*>(\d+)<\/text>/g;

    for (const [hexCode, svg] of svgByHex.entries()) {
      const ch = neededHexMap.get(hexCode);
      if (!ch) continue;
      const paths = [];
      for (const m of svg.matchAll(pathRe)) paths.push(m[1]);
      const coords = [];
      for (const m of svg.matchAll(numRe)) {
        coords.push(Math.round(parseFloat(m[1]) * 10) / 10);
        coords.push(Math.round(parseFloat(m[2]) * 10) / 10);
      }
      if (paths.length > 0) {
        strokesOut[ch] = [paths.join(''), coords];
      }
    }

    fs.writeFileSync(path.join(DATA_DIR, 'wkKanji.json'), JSON.stringify(wkKanjiOut));
    fs.writeFileSync(path.join(DATA_DIR, 'joyoKanji.json'), JSON.stringify(buildJoyoKanjiOut(kanjiAllRaw)));
    fs.writeFileSync(path.join(DATA_DIR, 'wkBunproVocab.json'), JSON.stringify(wkBunproVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'bunproExtraVocab.json'), JSON.stringify(bunproExtraVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'yojiVocab.json'), JSON.stringify(yojiVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'joyoVocab.json'), JSON.stringify(joyoVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'tatoebaPool.json'), JSON.stringify(tatoebaPool));
    fs.writeFileSync(path.join(DATA_DIR, 'yojiTatoebaPool.json'), JSON.stringify(yojiTatoebaPool));
    fs.writeFileSync(path.join(DATA_DIR, 'nadeshikoPool.json'), existingNadeshikoStr);
    fs.writeFileSync(path.join(DATA_DIR, 'immersionKitPool.json'), updatedImmersionStr);
    fs.writeFileSync(path.join(DATA_DIR, 'wiktionaryPool.json'), JSON.stringify(wiktionaryPool));
    fs.writeFileSync(path.join(DATA_DIR, 'tedPool.json'), JSON.stringify(tedPool));
    fs.writeFileSync(path.join(DATA_DIR, 'kfttPool.json'), JSON.stringify(kfttPool));
    fs.writeFileSync(path.join(DATA_DIR, 'wikiPlacePool.json'), JSON.stringify(wikiPlacePool));
    fs.writeFileSync(path.join(DATA_DIR, 'kanjivgStrokes.json'), JSON.stringify(strokesOut));
    fs.writeFileSync(VERSION_FILE, DATASET_VERSION);

    console.log(
      `[kotonoha] Datasets ready (${Object.keys(wkKanjiOut).length} kanji, ${wkBunproVocab.length} WK/core vocab, ${bunproExtraVocab.length} JLPT/Bunpro extra vocab, ${joyoVocab.length} Jōyō vocab, ${Object.keys(tatoebaPool).length} Tatoeba pools, ${Object.keys(wiktionaryPool).length} Wiktionary pools, ${Object.keys(tedPool).length} TED pools, ${Object.keys(kfttPool).length} KFTT pools, ${Object.keys(wikiPlacePool).length} Wikipedia pools).`
    );
  })().finally(() => {
    pendingBuild = null;
  });

  return pendingBuild;
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  ensureDatasets().catch((err) => {
    console.error('[kotonoha] Dataset setup failed:', err);
    process.exit(1);
  });
}
