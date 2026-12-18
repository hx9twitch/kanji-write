import { SentenceSegment, SentenceUnit } from '../types/flashcard';
import { DIGIT_TO_KANJI_NUMERAL, ensureSegmentUnits } from '../utils/datasetBuilder';

interface VerticalSentenceProps {
  segments: SentenceSegment[];
  showFurigana: boolean;
  highlightTargetYellow?: boolean;
  activeCardId: string;
  isIrregularActive?: boolean;
  otherReviewCardIds: Set<string>;
  revealedUnitKeys: Set<string>;
  onRevealUnit: (key: string) => void;
}

function getTestedUnitMask(
  units: SentenceUnit[],
  activeCardId: string,
  isIrregularActive: boolean
): boolean[] {
  if (isIrregularActive) {
    return units.map(() => true);
  }

  const exactMatches = units.map((u) => u.isKanji && u.cardId === activeCardId);
  if (exactMatches.some(Boolean)) {
    return exactMatches;
  }

  const activeTerm = activeCardId.split('・')[0];
  const activeKanjiChars = Array.from(activeTerm).filter((ch) =>
    /[\u4e00-\u9faf\u3400-\u4dbf]/.test(ch)
  );
  const activeKanjiSet = new Set(activeKanjiChars);
  const charMatches = units.map((u) => u.isKanji && activeKanjiSet.has(u.text));
  if (charMatches.some(Boolean)) {
    return charMatches;
  }

  if (activeKanjiChars.length === 1) {
    const digitMatches = units.map(
      (u) => !u.isKanji && DIGIT_TO_KANJI_NUMERAL[u.text] === activeTerm
    );
    if (digitMatches.some(Boolean)) {
      return digitMatches;
    }
  }

  return units.map(() => true);
}

export function VerticalSentence({
  segments,
  showFurigana,
  highlightTargetYellow = false,
  activeCardId,
  isIrregularActive = false,
  otherReviewCardIds,
  revealedUnitKeys,
  onRevealUnit,
}: VerticalSentenceProps) {
  return (
    <div
      lang="ja"
      aria-label={segments.map((s) => (s.isTarget ? s.reading ?? s.text : s.text)).join('')}
      className="jp-vertical relative z-40 select-text text-slate-700 text-2xl sm:text-3xl lg:text-[32px] xl:text-[36px] font-normal leading-[2.05] tracking-[0.07em] h-full max-h-full pr-7 sm:pr-9 pl-2"
    >
      {segments.map((segment, segIdx) => {
        const units = ensureSegmentUnits(segment);

        if (segment.isTarget) {
          const testedMask = getTestedUnitMask(units, activeCardId, isIrregularActive);
          return (
            <span
              key={`${segIdx}-target`}
              className={`inline-block align-middle border-2 border-slate-900 rounded-md px-1.5 py-1.5 my-1 leading-[1.35] transition-colors ${
                highlightTargetYellow ? 'bg-yellow-200/85' : 'bg-slate-50/80'
              }`}
            >
              {units.map((u, uIdx) =>
                testedMask[uIdx] ? (
                  <strong key={`${segIdx}-${uIdx}`} className="font-extrabold text-slate-950">
                    {u.reading}
                  </strong>
                ) : (
                  <span key={`${segIdx}-${uIdx}`} className="font-normal text-slate-700">
                    {u.reading}
                  </span>
                )
              )}
            </span>
          );
        }

        return units.map((u, uIdx) => {
          const unitKey = `${segIdx}-${uIdx}`;
          const inOtherReviewStack =
            u.isKanji && Boolean(u.cardId) && otherReviewCardIds.has(u.cardId as string);
          const isHiddenAsHiragana = inOtherReviewStack && !revealedUnitKeys.has(unitKey);

          if (isHiddenAsHiragana) {
            return (
              <button
                key={unitKey}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRevealUnit(unitKey);
                }}
                aria-label={`Reveal kanji for ${u.reading}`}
                className="inline-block align-middle border-2 border-dotted border-slate-500 hover:border-slate-900 rounded-md px-1 py-1 my-0.5 bg-slate-50/80 hover:bg-slate-100 text-slate-900 font-medium leading-[1.3] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {u.reading}
              </button>
            );
          }

          if (u.isKanji && u.reading && showFurigana) {
            return (
              <ruby key={unitKey}>
                {u.text}
                <rp>(</rp>
                <rt>{u.reading}</rt>
                <rp>)</rp>
              </ruby>
            );
          }

          return <span key={unitKey}>{u.text}</span>;
        });
      })}
    </div>
  );
}
