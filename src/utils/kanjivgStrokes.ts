import kanjivgStrokesRaw from '../data/kanjivgStrokes.json';

export interface KanjiStrokeNumber {
  n: number;
  x: number;
  y: number;
}

export interface KanjiVGEntry {
  paths: string[];
  nums: KanjiStrokeNumber[];
}

type RawKanjiVGTuple = [string, number[]];

const RAW_STROKES = kanjivgStrokesRaw as unknown as Record<string, RawKanjiVGTuple>;
const PARSED_CACHE = new Map<string, KanjiVGEntry | null>();

export function getKanjiVGStrokeData(kanji: string): KanjiVGEntry | null {
  if (PARSED_CACHE.has(kanji)) {
    return PARSED_CACHE.get(kanji) ?? null;
  }

  const raw = RAW_STROKES[kanji];
  if (!raw || !Array.isArray(raw) || typeof raw[0] !== 'string') {
    PARSED_CACHE.set(kanji, null);
    return null;
  }

  const [pathsStr, coords = []] = raw;
  const paths = pathsStr
    .split(/(?=M)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const nums: KanjiStrokeNumber[] = [];
  for (let i = 0; i < paths.length; i++) {
    const x = coords[i * 2];
    const y = coords[i * 2 + 1];
    if (typeof x === 'number' && typeof y === 'number') {
      nums.push({ n: i + 1, x, y });
    }
  }

  const entry: KanjiVGEntry = { paths, nums };
  PARSED_CACHE.set(kanji, entry);
  return entry;
}
