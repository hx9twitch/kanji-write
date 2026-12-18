import { useMemo } from 'react';
import { motion } from 'motion/react';
import { getKanjiVGStrokeData, KanjiStrokeNumber } from '../utils/kanjivgStrokes';
import { SentenceUnit } from '../types/flashcard';
import { DIGIT_TO_KANJI_NUMERAL, WK_KANJI } from '../utils/datasetBuilder';

interface AnimatedKanjiWordProps {
  displayTerm: string;
  displayReading: string;
  activeCardId: string;
  isIrregularActive: boolean;
  targetUnits: SentenceUnit[];
  otherReviewCardIds: Set<string>;
  revealedKanjiIndices: Set<number>;
  onRevealKanjiIndex: (index: number) => void;
  replayCount: number;
  showStrokeNumbers: boolean;
}

const STROKE_DURATION = 0.55;
const STROKE_STEP_DELAY = 0.5;

function getStrokeData(kanji: string): { paths: string[]; nums: KanjiStrokeNumber[] } | null {
  const exact = getKanjiVGStrokeData(kanji);
  if (exact) {
    return { paths: exact.paths, nums: exact.nums };
  }

  const wkEntry = WK_KANJI[kanji];
  if (!wkEntry?.st) return null;

  const paths = wkEntry.st
    .split(/(?=M)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const nums: KanjiStrokeNumber[] = paths.map((d, idx) => {
    const match = d.match(/^M\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
    const rawX = match ? Number(match[1]) - 3 : 8 + Math.floor(idx / 9) * 14;
    const rawY = match ? Number(match[2]) - 2 : 12 + (idx % 9) * 10;
    const x = Math.max(4, Math.min(96, rawX));
    const y = Math.max(10, Math.min(102, rawY));
    return { n: idx + 1, x, y };
  });

  return { paths, nums };
}

interface RenderCharacterProps {
  char: string;
  boxSizeClass: string;
  strokeOffset: number;
  animKey: string;
  showStrokeNumbers: boolean;
}

function AnimatedKanjiBox({
  char,
  boxSizeClass,
  strokeOffset,
  animKey,
  showStrokeNumbers,
}: RenderCharacterProps) {
  const strokeData = getStrokeData(char);

  if (!strokeData) {
    return (
      <span
        style={{ fontFamily: 'var(--font-serif-jp)' }}
        className="text-5xl sm:text-6xl lg:text-7xl font-bold text-slate-900 leading-none select-none"
      >
        {char}
      </span>
    );
  }

  return (
    <div
      key={animKey}
      className={`relative ${boxSizeClass} rounded-2xl border border-slate-200 bg-slate-50/60 shrink-0`}
    >
      <svg
        viewBox="0 0 109 109"
        className="w-full h-full"
        role="img"
        aria-label={`${char} animated stroke order`}
      >
        <line
          x1="54.5"
          y1="0"
          x2="54.5"
          y2="109"
          stroke="#e2e8f0"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />
        <line
          x1="0"
          y1="54.5"
          x2="109"
          y2="54.5"
          stroke="#e2e8f0"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />

        <g
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {strokeData.paths.map((d, strokeIdx) => (
            <path key={`ghost-${strokeIdx}`} d={d} />
          ))}
        </g>

        <g
          fill="none"
          stroke="#0f172a"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {strokeData.paths.map((d, strokeIdx) => {
            const delay = (strokeOffset + strokeIdx) * STROKE_STEP_DELAY;
            return (
              <motion.path
                key={`stroke-${strokeIdx}`}
                d={d}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{
                  pathLength: {
                    delay,
                    duration: STROKE_DURATION,
                    ease: [0.22, 1, 0.36, 1],
                  },
                  opacity: {
                    delay,
                    duration: 0.05,
                  },
                }}
              />
            );
          })}
        </g>

        {showStrokeNumbers && (
          <g className="select-none" style={{ fontFamily: 'var(--font-mono)' }}>
            {strokeData.nums.map((num, strokeIdx) => {
              const delay = (strokeOffset + strokeIdx) * STROKE_STEP_DELAY;
              return (
                <motion.text
                  key={`num-${num.n}`}
                  x={num.x}
                  y={num.y}
                  fontSize="7.5"
                  fontWeight="500"
                  fill="#dc2626"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.9 }}
                  transition={{ delay, duration: 0.2 }}
                >
                  {num.n}
                </motion.text>
              );
            })}
          </g>
        )}
      </svg>
    </div>
  );
}

export function AnimatedKanjiWord({
  displayTerm,
  displayReading,
  activeCardId,
  isIrregularActive,
  targetUnits,
  otherReviewCardIds,
  revealedKanjiIndices,
  onRevealKanjiIndex,
  replayCount,
  showStrokeNumbers,
}: AnimatedKanjiWordProps) {
  const activeKanjiTerm = activeCardId.split('・')[0];
  const activeKanjiChars = useMemo(
    () => Array.from(activeKanjiTerm).filter((ch) => /[\u4e00-\u9faf\u3400-\u4dbf]/.test(ch)),
    [activeKanjiTerm]
  );
  const activeKanjiSet = useMemo(() => new Set(activeKanjiChars), [activeKanjiChars]);

  // For regular (non-irregular) cards, render the full target word (including okurigana/suffixes
  // like 一つ, 二つ, 大きい, ５日, ６月) whenever targetUnits includes the tested kanji or numeral.
  const useTargetUnits = useMemo(() => {
    if (isIrregularActive || targetUnits.length === 0) return false;
    return targetUnits.some(
      (u) =>
        (u.isKanji && (u.cardId === activeCardId || activeKanjiSet.has(u.text))) ||
        (!u.isKanji &&
          activeKanjiChars.length === 1 &&
          DIGIT_TO_KANJI_NUMERAL[u.text] === activeKanjiTerm)
    );
  }, [isIrregularActive, targetUnits, activeCardId, activeKanjiSet, activeKanjiChars, activeKanjiTerm]);

  const displayItems = useMemo(() => {
    if (useTargetUnits) {
      const hasExactTested = targetUnits.some((u) => u.isKanji && u.cardId === activeCardId);
      const hasCharTested = targetUnits.some((u) => u.isKanji && activeKanjiSet.has(u.text));

      return targetUnits.map((unit, idx) => {
        const isNumeralMatch =
          !unit.isKanji &&
          !hasExactTested &&
          !hasCharTested &&
          activeKanjiChars.length === 1 &&
          DIGIT_TO_KANJI_NUMERAL[unit.text] === activeKanjiTerm;

        if (isNumeralMatch) {
          return {
            idx,
            text: activeKanjiTerm,
            reading: unit.reading,
            isKanji: true,
            isTested: true,
            shouldHideInitially: false,
            isCurrentlyHidden: false,
          };
        }

        const isTested =
          unit.isKanji &&
          (hasExactTested ? unit.cardId === activeCardId : activeKanjiSet.has(unit.text));
        const shouldHideInitially =
          unit.isKanji &&
          !isTested &&
          Boolean(unit.cardId) &&
          otherReviewCardIds.has(unit.cardId as string);
        const isCurrentlyHidden = shouldHideInitially && !revealedKanjiIndices.has(idx);
        return {
          idx,
          text: unit.text,
          reading: unit.reading,
          isKanji: unit.isKanji,
          isTested,
          shouldHideInitially,
          isCurrentlyHidden,
        };
      });
    }

    // Irregular compound (e.g. 今日・きょう, 一日・ついたち) or pure-kana fallback sentence
    const chars = Array.from(displayTerm);
    return chars.map((ch, idx) => ({
      idx,
      text: ch,
      reading: displayReading,
      isKanji: Boolean(getStrokeData(ch)),
      isTested: true,
      shouldHideInitially: false,
      isCurrentlyHidden: false,
    }));
  }, [
    useTargetUnits,
    targetUnits,
    activeCardId,
    activeKanjiTerm,
    activeKanjiChars,
    activeKanjiSet,
    otherReviewCardIds,
    revealedKanjiIndices,
    displayTerm,
    displayReading,
  ]);

  const totalCharBoxes = displayItems.filter((item) => item.isKanji).length;
  const isMultiBox = totalCharBoxes > 1;
  const boxSizeClass = isMultiBox
    ? 'w-28 h-28 sm:w-36 sm:h-36 lg:w-40 lg:h-40'
    : 'w-40 h-40 sm:w-44 sm:h-44 lg:w-52 lg:h-52';

  let cumulativeInitialStrokes = 0;
  let cumulativeReplayStrokes = 0;

  return (
    <div
      lang="ja"
      aria-label={
        useTargetUnits
          ? `${displayItems.map((d) => d.text).join('')}・${displayItems.map((d) => d.reading).join('')}`
          : `${displayTerm}・${displayReading}`
      }
      className="flex flex-col items-center justify-center gap-3 sm:gap-4"
    >
      {/* Animated Kanji (or multi-kanji word in word order) */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
        {displayItems.map((item) => {
          if (!item.isKanji) {
            return (
              <span
                key={`kana-${item.idx}-${item.text}`}
                style={{ fontFamily: 'var(--font-serif-jp)' }}
                className="text-4xl sm:text-5xl font-semibold text-slate-800 leading-none select-none px-0.5"
              >
                {item.text}
              </span>
            );
          }

          if (item.isCurrentlyHidden) {
            return (
              <button
                key={`hidden-${item.idx}-${item.text}`}
                type="button"
                onClick={() => onRevealKanjiIndex(item.idx)}
                aria-label={`Reveal kanji for ${item.reading}`}
                className={`relative ${boxSizeClass} rounded-2xl border-2 border-dashed border-slate-400 bg-slate-50 hover:bg-slate-100 hover:border-slate-700 transition-colors flex flex-col items-center justify-center gap-1.5 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900`}
              >
                <span
                  style={{ fontFamily: 'var(--font-serif-jp)' }}
                  className="text-2xl sm:text-3xl font-semibold text-slate-800 leading-none"
                >
                  {item.reading}
                </span>
                <span className="text-[11px] font-mono text-slate-400">Click to reveal</span>
              </button>
            );
          }

          const strokeData = getStrokeData(item.text);
          const strokeCount = strokeData?.paths.length ?? 0;

          let strokeOffset = 0;
          if (replayCount > 0) {
            strokeOffset = cumulativeReplayStrokes;
            cumulativeReplayStrokes += strokeCount;
          } else if (item.shouldHideInitially) {
            // Revealed manually on click: animate immediately from stroke 1
            strokeOffset = 0;
          } else {
            strokeOffset = cumulativeInitialStrokes;
            cumulativeInitialStrokes += strokeCount;
            cumulativeReplayStrokes += strokeCount;
          }

          return (
            <AnimatedKanjiBox
              key={`kanji-${item.idx}-${item.text}-${replayCount}`}
              char={item.text}
              boxSizeClass={boxSizeClass}
              strokeOffset={strokeOffset}
              animKey={`kanji-${item.idx}-${item.text}-${replayCount}`}
              showStrokeNumbers={showStrokeNumbers}
            />
          );
        })}
      </div>

      {/* Full reading directly below the kanji cards */}
      <span
        style={{ fontFamily: 'var(--font-serif-jp)' }}
        className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-slate-800 leading-tight text-center"
      >
        {useTargetUnits
          ? displayItems.map((item) =>
              item.isTested ? (
                <strong key={`r-${item.idx}`} className="font-bold text-slate-950">
                  {item.reading}
                </strong>
              ) : (
                <span key={`r-${item.idx}`} className="font-normal text-slate-600">
                  {item.reading}
                </span>
              )
            )
          : displayReading}
      </span>
    </div>
  );
}
