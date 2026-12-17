export interface KanjiStrokeNumber {
  n: number;
  x: number;
  y: number;
}

export const KANJIVG_STROKES: Record<string, { paths: string[]; nums: KanjiStrokeNumber[] }> = {};
