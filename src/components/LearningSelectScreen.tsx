import { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { FlashcardData, LearningFilter, SRSCardState } from '../types/flashcard';
import {
  ALL_LEVELS,
  getCanonicalSrsId,
  getEligibleYojiCards,
  getFlashcardsByLevel,
  getLevelCardCount,
  getLevelLabel,
  isBunproLevel,
  isJoyoLevel,
  isWaniKaniLevel,
  pickRandomYojiCramCards,
} from '../utils/datasetBuilder';
import { SRS_STAGE_LABELS } from '../utils/srs';

interface LearningSelectScreenProps {
  headerLeft: React.ReactNode;
  mode?: 'learning' | 'cram';
  srsById: Record<string, SRSCardState>;
  onStartLearning: (cards: FlashcardData[]) => void;
  onStartCram: (cards: FlashcardData[]) => void;
  onResetCard: (cardId: string) => void;
}

export function LearningSelectScreen({
  headerLeft,
  mode = 'learning',
  srsById,
  onStartLearning,
  onStartCram,
  onResetCard,
}: LearningSelectScreenProps) {
  const [selectedLevel, setSelectedLevel] = useState<number | string>(1);
  const [filter, setFilter] = useState<LearningFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingResetCard, setPendingResetCard] = useState<FlashcardData | null>(null);

  useEffect(() => {
    if (!pendingResetCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingResetCard(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingResetCard]);

  const levelSummaries = useMemo(
    () =>
      ALL_LEVELS.map((lvl) => ({
        level: lvl,
        count: getLevelCardCount(lvl),
      })),
    []
  );

  const bunproSummaries = useMemo(
    () => levelSummaries.filter((item) => isBunproLevel(item.level) && item.count > 0),
    [levelSummaries]
  );

  const joyoSummary = useMemo(
    () => levelSummaries.find((item) => isJoyoLevel(item.level)),
    [levelSummaries]
  );

  const otherSummary = useMemo(
    () => levelSummaries.find((item) => item.level === 'other'),
    [levelSummaries]
  );

  const wkSummaries = useMemo(
    () => levelSummaries.filter((item) => isWaniKaniLevel(item.level) && item.count > 0),
    [levelSummaries]
  );

  const levelCards = useMemo(
    () => getFlashcardsByLevel(selectedLevel),
    [selectedLevel]
  );

  const isCardLearnedInSrs = (card: FlashcardData): boolean => {
    const srs = srsById[getCanonicalSrsId(card)] ?? srsById[card.id];
    if (!srs) return false;
    return Boolean(
      card.isIrregular ||
        !srs.unlockedReadings ||
        srs.unlockedReadings.includes(card.displayReading)
    );
  };

  const filteredCards = useMemo(() => {
    if (filter === 'learned') {
      return levelCards.filter((c) => isCardLearnedInSrs(c));
    }
    if (filter === 'not_learned') {
      return levelCards.filter((c) => !isCardLearnedInSrs(c));
    }
    return levelCards;
  }, [levelCards, filter, srsById]);

  const cardLookup = useMemo(() => {
    const map = new Map<string, FlashcardData>();
    for (const lvl of ALL_LEVELS) {
      for (const card of getFlashcardsByLevel(lvl)) {
        map.set(card.id, card);
      }
    }
    return map;
  }, []);

  const toggleCard = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectUnlearnedInLevel = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const card of levelCards) {
        if (!isCardLearnedInSrs(card)) {
          next.add(card.id);
        }
      }
      return next;
    });
  };

  const handleSelectFilteredInLevel = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const card of filteredCards) {
        next.add(card.id);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const selectedCards = useMemo(() => {
    const result: FlashcardData[] = [];
    for (const id of selectedIds) {
      const card = cardLookup.get(id);
      if (card) result.push(card);
    }
    return result;
  }, [selectedIds, cardLookup]);

  const eligibleYojiCards = useMemo(
    () => (mode === 'cram' ? getEligibleYojiCards(srsById) : []),
    [mode, srsById]
  );

  const handleLaunch = () => {
    if (selectedCards.length === 0) return;
    onStartLearning(selectedCards);
  };

  const handleLaunchCram = () => {
    if (selectedCards.length === 0) return;
    onStartCram(selectedCards);
  };

  const handleLaunchYojiCram = () => {
    const picked = pickRandomYojiCramCards(srsById, 10);
    if (picked.length === 0) return;
    onStartCram(picked);
  };

  const handleConfirmReset = () => {
    if (!pendingResetCard) return;
    onResetCard(pendingResetCard.id);
    setPendingResetCard(null);
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Heading Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex items-center gap-3 shrink-0">
            <select
              aria-label="Filter flashcards by learning status"
              value={filter}
              onChange={(e) => setFilter(e.target.value as LearningFilter)}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <option value="all">All</option>
              <option value="learned">Learned</option>
              <option value="not_learned">Not Learned</option>
            </select>

            <button
              type="button"
              onClick={
                mode === 'cram' ? handleSelectFilteredInLevel : handleSelectUnlearnedInLevel
              }
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {mode === 'cram'
                ? `Select ${filter === 'learned' ? 'Learned' : filter === 'not_learned' ? 'Unlearned' : 'All'} in ${getLevelLabel(selectedLevel)}`
                : `Select Unlearned in ${getLevelLabel(selectedLevel)}`}
            </button>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="px-3 py-2 text-xs font-medium rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Clear
              </button>
            )}

            {mode === 'cram' ? (
              <>
                <button
                  type="button"
                  disabled={eligibleYojiCards.length === 0}
                  onClick={handleLaunchYojiCram}
                  title={
                    eligibleYojiCards.length === 0
                      ? 'Learn kanji in Learning Mode first to unlock 四字熟語 composed of your known kanji'
                      : `Cram up to 10 random 四字熟語 from ${eligibleYojiCards.length} matching your known kanji`
                  }
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-800 hover:text-slate-900 hover:bg-slate-50 hover:border-slate-300 disabled:bg-slate-50 disabled:text-slate-400 disabled:border-slate-200 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  四字熟語 ({eligibleYojiCards.length})
                </button>
                <button
                  type="button"
                  disabled={selectedCards.length === 0}
                  onClick={handleLaunchCram}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Start Cram ({selectedCards.length})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={selectedCards.length === 0}
                  onClick={handleLaunchCram}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Cram ({selectedCards.length})
                </button>

                <button
                  type="button"
                  disabled={selectedCards.length === 0}
                  onClick={handleLaunch}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Start Learning ({selectedCards.length})
                </button>
              </>
            )}
          </div>
        </div>

        {/* Main Split: Study Levels (Left) + Flashcards (Right) */}
        <div className="flex-1 grid grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)] min-h-0">
          <aside
            aria-label="Study levels and categories"
            className="border-r border-slate-200 overflow-y-auto p-3 space-y-3 bg-slate-50/40"
          >
            <div className="space-y-1">
              <div className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider">
                WaniKani Levels
              </div>
              {wkSummaries.map((item) => {
                const isActive = item.level === selectedLevel;
                return (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => setSelectedLevel(item.level)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="text-xs font-semibold whitespace-nowrap">
                      {getLevelLabel(item.level)}
                    </span>
                    <span
                      className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                        isActive ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {bunproSummaries.length > 0 && (
              <div className="space-y-1">
                <div className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider">
                  Bunpro Categories
                </div>
                {bunproSummaries.map((item) => {
                  const isActive = item.level === selectedLevel;
                  return (
                    <button
                      key={item.level}
                      type="button"
                      onClick={() => setSelectedLevel(item.level)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="text-xs font-semibold whitespace-nowrap">
                        {getLevelLabel(item.level)}
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {joyoSummary && joyoSummary.count > 0 && (
              <div className="space-y-1">
                <div className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider">
                  Jōyō Supplement
                </div>
                <button
                  key={joyoSummary.level}
                  type="button"
                  onClick={() => setSelectedLevel(joyoSummary.level)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    joyoSummary.level === selectedLevel
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="text-xs font-semibold whitespace-nowrap">
                    {getLevelLabel(joyoSummary.level)}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                      joyoSummary.level === selectedLevel ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {joyoSummary.count}
                  </span>
                </button>
              </div>
            )}

            {otherSummary && otherSummary.count > 0 && (
              <div className="space-y-1">
                <div className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider">
                  Other
                </div>
                <button
                  key={otherSummary.level}
                  type="button"
                  onClick={() => setSelectedLevel(otherSummary.level)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    otherSummary.level === selectedLevel
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="text-xs font-semibold whitespace-nowrap">
                    {getLevelLabel(otherSummary.level)}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                      otherSummary.level === selectedLevel ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {otherSummary.count}
                  </span>
                </button>
              </div>
            )}
          </aside>

          <div className="overflow-y-auto p-6 sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-4 pb-5 mb-6 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {getLevelLabel(selectedLevel)}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Kanji readings and irregular pairs tested across matching vocabulary sentences
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredCards.length} of {levelCards.length} flashcards
              </span>
            </div>

            {filteredCards.length === 0 ? (
              <p className="text-sm text-slate-500 py-8">
                No flashcards match the current filter in {getLevelLabel(selectedLevel)}.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredCards.map((card) => {
                  const isSelected = selectedIds.has(card.id);
                  const srs = srsById[getCanonicalSrsId(card)] ?? srsById[card.id];
                  const isTileLearned = Boolean(
                    srs &&
                      (card.isIrregular ||
                        !srs.unlockedReadings ||
                        srs.unlockedReadings.includes(card.displayReading))
                  );
                  const isPaused = Boolean(
                    isTileLearned && srs?.pausedReadings?.includes(card.displayReading)
                  );
                  const isFocused = Boolean(
                    isTileLearned && srs?.focusedReading === card.displayReading
                  );
                  const status = !isTileLearned
                    ? 'Not Learned'
                    : isPaused
                      ? `Paused · ${SRS_STAGE_LABELS[srs!.stage]}`
                      : isFocused
                        ? `Focused · ${SRS_STAGE_LABELS[srs!.stage]}`
                        : SRS_STAGE_LABELS[srs!.stage];

                  return (
                    <div
                      key={card.id}
                      className={`relative rounded-xl border transition-all ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60 text-slate-900'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleCard(card.id)}
                        className="w-full h-full text-left p-4 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-baseline gap-1 min-w-0">
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className="text-2xl font-bold leading-none shrink-0"
                            >
                              {card.displayTerm}
                            </span>
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className={`text-base font-medium truncate ${
                                isSelected ? 'text-slate-200' : 'text-slate-700'
                              }`}
                            >
                              ・{card.displayReading}
                            </span>
                          </div>
                          {isSelected && <Check className="w-4 h-4 shrink-0 text-white mt-0.5" />}
                        </div>

                        <div
                          className={`mt-2.5 flex items-center gap-2 pr-8 text-[11px] font-mono ${
                            isSelected ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          <span
                            className={
                              !isSelected && isPaused
                                ? 'text-amber-600'
                                : !isSelected && isFocused
                                  ? 'text-emerald-700 font-semibold'
                                  : undefined
                            }
                          >
                            {status}
                          </span>
                          {card.isIrregular && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Irregular</span>
                            </>
                          )}
                        </div>
                      </button>

                      {isTileLearned && (
                        <button
                          type="button"
                          onClick={() => setPendingResetCard(card)}
                          aria-label={`Reset ${card.displayTerm}・${card.displayReading} to unlearned`}
                          title="Reset to unlearned"
                          className={`absolute bottom-2.5 right-2.5 w-7 h-7 rounded-lg flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                            isSelected
                              ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                              : 'text-slate-400 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reset Confirmation Popup */}
      {pendingResetCard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-card-dialog-title"
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setPendingResetCard(null)}
        >
          <div
            className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="reset-card-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Reset Card to Unlearned?
            </h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              This will reset{' '}
              <span
                lang="ja"
                style={{ fontFamily: 'var(--font-serif-jp)' }}
                className="font-semibold text-slate-900"
              >
                {pendingResetCard.displayTerm}・{pendingResetCard.displayReading}
              </span>{' '}
              back to unlearned and remove it from your review schedule.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingResetCard(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
