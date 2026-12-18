import { useMemo, useState } from 'react';
import { AppView, FlashcardData, SRSCardState, SessionSummary } from '../types/flashcard';
import { getFlashcardById, getLevelLabel, resolveReviewCard } from '../utils/datasetBuilder';

interface SummariesScreenProps {
  headerLeft: React.ReactNode;
  summaries: SessionSummary[];
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
  activeCramQueueIds: Set<string>;
  activeCramQueueCount: number;
  onNavigate: (view: AppView) => void;
  onCramCards: (cards: FlashcardData[]) => void;
  onAugmentCram: (cards: FlashcardData[]) => { addedCount: number; totalQueueCount: number };
  onDeleteSummary: (summaryId: string) => void;
  onClearAllSummaries: () => void;
}

type SummaryFilter = 'all' | 'review' | 'cram';

function formatSummaryTimestamp(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function resolveCard(
  id: string,
  cardsById: Record<string, FlashcardData>,
  srsById: Record<string, SRSCardState>
): FlashcardData | null {
  return resolveReviewCard(id, srsById[id], cardsById) ?? getFlashcardById(id) ?? cardsById[id] ?? null;
}

export function SummariesScreen({
  headerLeft,
  summaries,
  cardsById,
  srsById,
  activeCramQueueIds,
  activeCramQueueCount,
  onNavigate,
  onCramCards,
  onAugmentCram,
  onDeleteSummary,
  onClearAllSummaries,
}: SummariesScreenProps) {
  const [filter, setFilter] = useState<SummaryFilter>('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [augmentFeedbackById, setAugmentFeedbackById] = useState<Record<string, string>>({});

  const counts = useMemo(() => {
    let review = 0;
    let cram = 0;
    for (const s of summaries) {
      if (s.mode === 'review') review++;
      else cram++;
    }
    return { all: summaries.length, review, cram };
  }, [summaries]);

  const filteredSummaries = useMemo(() => {
    if (filter === 'all') return summaries;
    return summaries.filter((s) => s.mode === filter);
  }, [summaries, filter]);

  const handleAugmentClick = (summaryId: string, cards: FlashcardData[]) => {
    const result = onAugmentCram(cards);
    setAugmentFeedbackById((prev) => ({
      ...prev,
      [summaryId]:
        result.addedCount > 0
          ? `Added ${result.addedCount} ${result.addedCount === 1 ? 'card' : 'cards'} to cram`
          : 'Already in current cram',
    }));
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Heading Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex items-center gap-2.5 shrink-0">
            {activeCramQueueCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('cram')}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Resume Cram ({activeCramQueueCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('cram_select')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Cram Select
            </button>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Review Mode
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 lg:p-12">
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight text-balance">
                  Review and Cram Summaries
                </h1>
                <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
                  Review accuracy and missed cards from past review and cram sessions, or send missed
                  cards straight into a cram session.
                </p>
              </div>
            </div>

            {/* Filter & Clear Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    filter === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({counts.all})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('review')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    filter === 'review'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Review ({counts.review})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('cram')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    filter === 'cram'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cram ({counts.cram})
                </button>
              </div>

              {summaries.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  {confirmClearAll ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllSummaries();
                          setConfirmClearAll(false);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                      >
                        Confirm Clear History
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Clear History
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Summary List or Empty State */}
            {filteredSummaries.length === 0 ? (
              <div className="py-12 px-6 rounded-xl border border-slate-200 bg-slate-50/50 text-center flex flex-col items-center gap-3">
                <h2 className="text-lg font-semibold text-slate-900">
                  {summaries.length === 0
                    ? 'No Session Summaries Yet'
                    : `No ${filter === 'review' ? 'Review' : 'Cram'} Summaries Yet`}
                </h2>
                <p className="text-sm text-slate-600 max-w-md leading-relaxed">
                  Complete a Review queue or finish (or end early) a Cram session to record your
                  accuracy and missed cards here.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('cram_select')}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Start a Cram
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('review')}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Go to Review Mode
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 pb-6">
                {filteredSummaries.map((summary) => {
                  const missedCards = summary.incorrectCardIds
                    .map((id) => resolveCard(id, cardsById, srsById))
                    .filter((c): c is FlashcardData => Boolean(c));

                  const addableCards = missedCards.filter((c) => !activeCramQueueIds.has(c.id));
                  const hasActiveCram = activeCramQueueCount > 0;
                  const feedback = augmentFeedbackById[summary.id];
                  const modeText =
                    summary.mode === 'review'
                      ? 'Review Session'
                      : summary.endedEarly
                        ? 'Cram Session (Ended Early)'
                        : 'Cram Session';

                  return (
                    <section
                      key={summary.id}
                      className="p-5 sm:p-6 rounded-xl border border-slate-200 bg-white flex flex-col gap-4"
                    >
                      {/* Header Row: Metadata + Accuracy */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-medium text-slate-800">{modeText}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatSummaryTimestamp(summary.completedAt)}
                            </span>
                          </div>
                          <p className="text-xs font-mono tabular-nums text-slate-500">
                            {summary.correctAttempts} / {summary.totalAttempts}{' '}
                            {summary.totalAttempts === 1 ? 'answer' : 'answers'} correct
                            {' · '}
                            {summary.incorrectCardIds.length} missed{' '}
                            {summary.incorrectCardIds.length === 1 ? 'card' : 'cards'}
                          </p>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-left sm:text-right">
                            <p
                              className={`text-2xl font-semibold font-mono tabular-nums ${
                                summary.totalAttempts === 0
                                  ? 'text-slate-500'
                                  : summary.percentCorrect >= 80
                                    ? 'text-emerald-700'
                                    : summary.percentCorrect >= 50
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                              }`}
                            >
                              {summary.percentCorrect}%
                            </p>
                            <p className="text-xs text-slate-500">Correct</p>
                          </div>

                          <button
                            type="button"
                            onClick={() => onDeleteSummary(summary.id)}
                            aria-label={`Remove ${modeText} summary`}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {/* Missed Cards Area */}
                      <div className="pt-3 border-t border-slate-100">
                        {missedCards.length === 0 ? (
                          <p className="text-sm text-slate-500">
                            {summary.totalAttempts === 0
                              ? 'Ended before any cards were answered.'
                              : 'No missed cards in this session.'}
                          </p>
                        ) : (
                          <div className="space-y-4">
                            <div>
                              <h2 className="text-xs font-medium text-slate-500 mb-2.5 tabular-nums">
                                Incorrect Cards ({missedCards.length})
                              </h2>
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                {missedCards.map((card) => (
                                  <div
                                    key={card.id}
                                    className="px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 min-w-0"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-base font-medium text-slate-900 truncate">
                                        {card.displayTerm}
                                      </p>
                                      <p className="text-xs text-slate-600 truncate">
                                        {srsById[card.id]?.unlockedReadings?.join('・') ??
                                          card.displayReading}
                                      </p>
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                                      {getLevelLabel(card.wkLevel)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => onCramCards(missedCards)}
                                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                              >
                                Cram Missed Cards
                              </button>

                              <button
                                type="button"
                                disabled={!hasActiveCram || addableCards.length === 0}
                                onClick={() => handleAugmentClick(summary.id, missedCards)}
                                title={
                                  !hasActiveCram
                                    ? 'Start a cram session first to add missed cards to it'
                                    : addableCards.length === 0
                                      ? 'All missed cards are already in the current cram queue'
                                      : `Add ${addableCards.length} missed cards to the current cram queue`
                                }
                                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 disabled:bg-slate-50 disabled:text-slate-400 disabled:border-slate-200 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                              >
                                {hasActiveCram
                                  ? addableCards.length > 0
                                    ? `Add to Current Cram (+${addableCards.length})`
                                    : 'Already in Current Cram'
                                  : 'Add to Current Cram'}
                              </button>

                              {feedback && (
                                <span className="text-xs text-emerald-700 font-medium">
                                  {feedback}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
