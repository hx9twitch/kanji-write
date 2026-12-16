import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'src/data');

const DATASET_VERSION = '4';
const VERSION_FILE = path.join(DATA_DIR, '.dataset-version');

const REQUIRED_FILES = [
  'wkKanji.json',
  'wkBunproVocab.json',
  'bunproExtraVocab.json',
  'yojiVocab.json',
  'tatoebaPool.json',
  'yojiTatoebaPool.json',
  'nadeshikoPool.json',
  'immersionKitPool.json',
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

function annotateSentence(sentence, surface, surfaceMarkup, furiganaByText) {
  // Build token markup across sentence using longest greedy match against JmdictFurigana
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
      const fMarkup = furiganaByText.get(sub);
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
  ['檸檬', 'れもん'],
  ['珈琲', 'コーヒー'],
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

let pendingBuild = null;

export async function ensureDatasets() {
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
    const ojExamplesByReading = new Map();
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
          if (chosenWord && exJa.includes(chosenWord)) {
            if (!ojExamplesByWord.has(chosenWord)) ojExamplesByWord.set(chosenWord, []);
            const arr = ojExamplesByWord.get(chosenWord);
            if (arr.length < 2 && !arr.some((x) => x.ja === exJa)) {
              arr.push({ ja: exJa, en: exEn });
            }
          } else if (exReadingKey.length >= 3 && exJa.includes(exReadingKey)) {
            if (!ojExamplesByReading.has(exReadingKey)) ojExamplesByReading.set(exReadingKey, []);
            const arr = ojExamplesByReading.get(exReadingKey);
            if (arr.length < 2 && !arr.some((x) => x.ja === exJa)) {
              arr.push({ ja: exJa, en: exEn });
            }
          }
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
    for (const [w, rRaw] of MUST_HAVE_EXTRA) {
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
        wk: 'other',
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

    // 6. wkKanji.json: all 2,026 WaniKani kanji (wk: 1..60) + all non-WK KANJIDIC2 kanji (wk: 0) used in vocab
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
      if (entry.wk_level) addKanjiEntry(ch, entry);
    }
    for (const list of [wkBunproVocab, bunproExtraVocab, yojiVocab]) {
      for (const item of list) {
        for (const ch of Array.from(item.w)) {
          if (KANJI_REGEX.test(ch) && !wkKanjiOut[ch] && kanjiAllRaw[ch]) {
            addKanjiEntry(ch, kanjiAllRaw[ch]);
          }
        }
      }
    }

    // 7. JmdictFurigana index for sentence markup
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
    for (const v of [...wkBunproVocab, ...bunproExtraVocab, ...yojiVocab]) {
      if (!readingByWord.has(v.w)) readingByWord.set(v.w, v.r);
    }

    const targetWordsNormal = new Set([
      ...wkBunproVocab.map((v) => v.w),
      ...bunproExtraVocab.map((v) => v.w),
    ]);
    const targetWordsYoji = new Set(yojiVocab.map((v) => v.w));

    const tatoebaPool = {};
    const yojiTatoebaPool = {};

    const addExample = (pool, wordKey, tuple) => {
      if (!pool[wordKey]) pool[wordKey] = [];
      const arr = pool[wordKey];
      if (arr.length >= 3) return;
      if (arr.some((x) => x[1] === tuple[1])) return;
      arr.push(tuple);
    };

    for (const w of jmdict.words) {
      const kanjiTexts = w.kanji.map((k) => k.text);
      const matchesNormal = kanjiTexts.some((t) => targetWordsNormal.has(t));
      const matchesYoji = kanjiTexts.some((t) => targetWordsYoji.has(t));
      if (!matchesNormal && !matchesYoji) continue;

      for (const s of w.sense) {
        if (!s.examples || s.examples.length === 0) continue;
        for (const ex of s.examples) {
          const jpnSent = ex.sentences?.find((x) => x.lang === 'jpn')?.text;
          const engSent = ex.sentences?.find((x) => x.lang === 'eng')?.text;
          if (!jpnSent || !engSent) continue;
          const rawSurface = ex.text || kanjiTexts[0];

          const matchTargets = kanjiTexts.filter((kt) => jpnSent.includes(kt));
          const surface = jpnSent.includes(rawSurface) ? rawSurface : matchTargets[0];
          if (!surface) continue;

          const surfaceReading = readingByWord.get(surface) || '';
          const surfaceMarkup =
            furiganaByWordReading.get(`${surface}・${surfaceReading}`) ||
            furiganaByText.get(surface) ||
            (surfaceReading ? `[${surface}|${surfaceReading}]` : surface);
          const markup = annotateSentence(jpnSent, surface, surfaceMarkup, furiganaByText);

          if (targetWordsNormal.has(surface)) {
            addExample(tatoebaPool, surface, [surface, markup, engSent]);
          } else {
            for (const kt of matchTargets) {
              if (targetWordsNormal.has(kt)) {
                addExample(tatoebaPool, kt, [kt, markup, engSent]);
              }
            }
          }

          if (targetWordsYoji.has(surface)) {
            addExample(yojiTatoebaPool, surface, [surface, markup, engSent]);
          } else {
            for (const kt of matchTargets) {
              if (targetWordsYoji.has(kt)) {
                addExample(yojiTatoebaPool, kt, [kt, markup, engSent]);
              }
            }
          }
        }
      }
    }

    // Backfill Tatoeba pool with OpenJLPT examples for any target word with < 2 sentences
    for (const surface of targetWordsNormal) {
      if ((tatoebaPool[surface]?.length || 0) >= 2) continue;
      const surfaceReading = readingByWord.get(surface) || '';
      const surfaceMarkup =
        furiganaByWordReading.get(`${surface}・${surfaceReading}`) ||
        furiganaByText.get(surface) ||
        (surfaceReading ? `[${surface}|${surfaceReading}]` : surface);

      for (const { ja, en } of ojExamplesByWord.get(surface) || []) {
        if ((tatoebaPool[surface]?.length || 0) >= 2) break;
        const markup = annotateSentence(ja, surface, surfaceMarkup, furiganaByText);
        addExample(tatoebaPool, surface, [surface, markup, en]);
      }

      if ((tatoebaPool[surface]?.length || 0) < 2 && surfaceReading.length >= 3) {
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
    }

    // 8. KanjiVG strokes
    const usedKanjiSet = new Set(Object.keys(wkKanjiOut));
    for (const list of [wkBunproVocab, bunproExtraVocab, yojiVocab]) {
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
    fs.writeFileSync(path.join(DATA_DIR, 'wkBunproVocab.json'), JSON.stringify(wkBunproVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'bunproExtraVocab.json'), JSON.stringify(bunproExtraVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'yojiVocab.json'), JSON.stringify(yojiVocab));
    fs.writeFileSync(path.join(DATA_DIR, 'tatoebaPool.json'), JSON.stringify(tatoebaPool));
    fs.writeFileSync(path.join(DATA_DIR, 'yojiTatoebaPool.json'), JSON.stringify(yojiTatoebaPool));
    fs.writeFileSync(path.join(DATA_DIR, 'nadeshikoPool.json'), '{}');
    fs.writeFileSync(path.join(DATA_DIR, 'immersionKitPool.json'), '{}');
    fs.writeFileSync(path.join(DATA_DIR, 'kanjivgStrokes.json'), JSON.stringify(strokesOut));
    fs.writeFileSync(VERSION_FILE, DATASET_VERSION);

    console.log(
      `[kotonoha] Datasets ready (${Object.keys(wkKanjiOut).length} kanji, ${wkBunproVocab.length} WK/core vocab, ${bunproExtraVocab.length} JLPT/Bunpro extra vocab, ${Object.keys(tatoebaPool).length} sentence pools).`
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
