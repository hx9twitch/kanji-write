import { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { FlashcardData, LearningFilter, SRSCardState } from '../types/flashcard';
import { ALL_LEVELS, getFlashcardsByLevel, getLevelCardCount, getLevelLabel } from '../utils/datasetBuilder';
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
  const [selectedLevel, setSelectedLevel] = useState<number | string>('n5');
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
    () => levelSummaries.filter((item) => typeof item.level === 'string' && item.level !== 'other'),
    [levelSummaries]
  );

  const otherSummary = useMemo(
    () => levelSummaries.find((item) => item.level === 'other'),
    [levelSummaries]
  );

  const wkSummaries = useMemo(
    () => levelSummaries.filter((item) => typeof item.level === 'number'),
    [levelSummaries]
  );

  const levelCards = useMemo(
    () => getFlashcardsByLevel(selectedLevel),
    [selectedLevel]
  );

  const filteredCards = useMemo(() => {
    if (filter === 'learned') {
      return levelCards.filter((c) => Boolean(srsById[c.id]));
    }
    if (filter === 'not_learned') {
      return levelCards.filter((c) => !srsById[c.id]);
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
        if (!srsById[card.id]) {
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

  const handleLaunch = () => {
    if (selectedCards.length === 0) return;
    onStartLearning(selectedCards);
  };

  const handleLaunchCram = () => {
    if (selectedCards.length === 0) return;
    onStartCram(selectedCards);
  };

  const handleConfirmResetCard = () => {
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
              <button
                type="button"
                disabled={selectedCards.length === 0}
                onClick={handleLaunchCram}
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Start Cram ({selectedCards.length})
              </button>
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
            {otherSummary && (
              <div className="space-y-1">
                <div className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider">
                  Other
                </div>
                {(() => {
                  const isActive = otherSummary.level === selectedLevel;
                  return (
                    <button
                      key={otherSummary.level}
                      type="button"
                      onClick={() => setSelectedLevel(otherSummary.level)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="text-xs font-semibold whitespace-nowrap">
                        {getLevelLabel(otherSummary.level)}
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {otherSummary.count}
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}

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
          </aside>

          {/* Flashcard Selection Area */}
          <main className="p-6 overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredCards.map((card) => {
                const isSelected = selectedIds.has(card.id);
                const srs = srsById[card.id];
                const stageLabel = srs ? SRS_STAGE_LABELS[srs.stage] : null;

                return (
                  <div
                    key={card.id}
                    onClick={() => toggleCard(card.id)}
                    className={`group relative p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'border-slate-900 bg-slate-900/[0.02] shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-2xl font-bold tracking-tight text-slate-900 font-sans">
                          {card.displayTerm}
                        </div>
                        <div className="text-xs font-medium text-slate-500 mt-0.5">
                          {card.displayReading}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {srs && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                            {stageLabel}
                          </span>
                        )}
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors ${
                            isSelected
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'border-slate-300 bg-white group-hover:border-slate-400'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                      <span>{card.vocabs.length} {card.vocabs.length === 1 ? 'vocab' : 'vocabs'}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingResetCard(card);
                        }}
                        title="Reset Card Progress"
                        className="p-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {filteredCards.length === 0 && (
                <div className="col-span-full py-16 text-center text-sm text-slate-400">
                  No flashcards found for this filter in {getLevelLabel(selectedLevel)}.
                </div>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Reset Card Confirmation Modal */}
      {pendingResetCard && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <h3 className="text-base font-semibold text-slate-900">
              Reset Progress for "{pendingResetCard.displayTerm}"?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              This will clear SRS progress and return this card to unlearned state.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingResetCard(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetCard}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors"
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
