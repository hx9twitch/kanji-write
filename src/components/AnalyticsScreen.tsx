import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { AppView } from '../types/flashcard';
import {
  getExceptionsAnalytics,
  getJoyoAnalytics,
  getKanjiAnalytics,
  getReadingCoverageAnalytics,
  getSentenceAnalytics,
} from '../utils/datasetBuilder';
import { ExceptionsPage } from './analytics/ExceptionsPage';
import { JoyoGapPage } from './analytics/JoyoGapPage';
import { KanjiPatternsPage } from './analytics/KanjiPatternsPage';
import { ReadingCoveragePage } from './analytics/ReadingCoveragePage';
import { SentenceGapsPage } from './analytics/SentenceGapsPage';
import { SentenceOverlapPage } from './analytics/SentenceOverlapPage';
import { AnalyticsSubPage, SentenceOverviewPage } from './analytics/SentenceOverviewPage';

interface AnalyticsScreenProps {
  headerLeft: React.ReactNode;
  initialSubPage?: AnalyticsSubPage;
  onNavigate: (view: AppView) => void;
  onOpenKanjiInDictionary: (kanji: string) => void;
}

export function AnalyticsScreen({
  headerLeft,
  initialSubPage = 'overview',
  onNavigate,
  onOpenKanjiInDictionary,
}: AnalyticsScreenProps) {
  const [subPage, setSubPage] = useState<AnalyticsSubPage>(initialSubPage);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSubPage(initialSubPage);
  }, [initialSubPage]);

  const sentenceAnalytics = useMemo(() => getSentenceAnalytics(), []);
  const kanjiAnalytics = useMemo(() => getKanjiAnalytics(), []);
  const joyoAnalytics = useMemo(() => getJoyoAnalytics(), []);
  const readingCoverageAnalytics = useMemo(() => getReadingCoverageAnalytics(), []);
  const exceptionsAnalytics = useMemo(() => getExceptionsAnalytics(), []);

  const subPages = useMemo(
    () => [
      {
        id: 'overview' as AnalyticsSubPage,
        label: 'Sentence Facts',
        metric: `${sentenceAnalytics.uniqueSentences.toLocaleString()}`,
      },
      {
        id: 'overlap' as AnalyticsSubPage,
        label: 'Overlap Explorer',
        metric: `${sentenceAnalytics.sharedSentences.length.toLocaleString()}`,
      },
      {
        id: 'gaps' as AnalyticsSubPage,
        label: 'Sentence Gaps',
        metric: `${sentenceAnalytics.cardsWithZeroReal.toLocaleString()}`,
      },
      {
        id: 'kanji' as AnalyticsSubPage,
        label: 'Unique Kanji',
        metric: `${(
          kanjiAnalytics.exclusiveSinglesAndPairs.length +
          kanjiAnalytics.uniqueKanjiWithSharedOthers.length +
          kanjiAnalytics.oneSidedDependencies.length
        ).toLocaleString()}`,
      },
      {
        id: 'joyo' as AnalyticsSubPage,
        label: 'Jōyō Gaps',
        metric: `${joyoAnalytics.missingCount.toLocaleString()}`,
      },
      {
        id: 'readings' as AnalyticsSubPage,
        label: 'Readings',
        metric: `${readingCoverageAnalytics.coveragePct.toFixed(1)}%`,
      },
      {
        id: 'exceptions' as AnalyticsSubPage,
        label: 'Exceptions',
        metric: `${(
          exceptionsAnalytics.counts.exceptionsTotal + exceptionsAnalytics.counts.rareTotal
        ).toLocaleString()}`,
      },
    ],
    [
      sentenceAnalytics,
      kanjiAnalytics,
      joyoAnalytics,
      readingCoverageAnalytics,
      exceptionsAnalytics,
    ]
  );

  const selectSubPage = (next: AnalyticsSubPage) => {
    setSubPage(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const currentIndex = subPages.findIndex((p) => p.id === subPage);
  const prevPage = currentIndex > 0 ? subPages[currentIndex - 1] : null;
  const nextPage =
    currentIndex >= 0 && currentIndex < subPages.length - 1 ? subPages[currentIndex + 1] : null;

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('dictionary')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Dictionary
            </button>
            <button
              type="button"
              onClick={() => onNavigate('learning_select')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Learning Select
            </button>
          </div>
        </div>

        {/* Analytics Sub-Page Navigation Bar */}
        <nav
          aria-label="Analytics sub-pages"
          className="px-6 sm:px-8 border-b border-slate-200 bg-slate-50/60 shrink-0 overflow-x-auto"
        >
          <div className="max-w-5xl mx-auto flex items-center gap-6">
            {subPages.map((page) => {
              const isActive = page.id === subPage;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => selectSubPage(page.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-3.5 text-xs sm:text-sm font-medium whitespace-nowrap flex items-center gap-2 transition-colors border-b-2 -mb-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    isActive
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span>{page.label}</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      isActive ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    {page.metric}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Scrollable Sub-Page Body */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 sm:p-8 lg:p-10">
          <div className="max-w-5xl mx-auto space-y-10">
            {subPage === 'overview' && (
              <SentenceOverviewPage data={sentenceAnalytics} onSelectSubPage={selectSubPage} />
            )}

            {subPage === 'overlap' && (
              <SentenceOverlapPage
                data={sentenceAnalytics}
                onOpenKanjiInDictionary={onOpenKanjiInDictionary}
              />
            )}

            {subPage === 'gaps' && (
              <SentenceGapsPage
                analytics={sentenceAnalytics}
                onOpenKanjiInDictionary={onOpenKanjiInDictionary}
              />
            )}

            {subPage === 'kanji' && (
              <KanjiPatternsPage onOpenKanjiInDictionary={onOpenKanjiInDictionary} />
            )}

            {subPage === 'joyo' && (
              <JoyoGapPage
                data={joyoAnalytics}
                onOpenKanjiInDictionary={onOpenKanjiInDictionary}
              />
            )}

            {subPage === 'readings' && (
              <ReadingCoveragePage
                data={readingCoverageAnalytics}
                onOpenKanjiInDictionary={onOpenKanjiInDictionary}
              />
            )}

            {subPage === 'exceptions' && (
              <ExceptionsPage onOpenKanjiInDictionary={onOpenKanjiInDictionary} />
            )}

            {/* Footer Sub-Page Stepper */}
            <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
              {prevPage ? (
                <button
                  type="button"
                  onClick={() => selectSubPage(prevPage.id)}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{prevPage.label}</span>
                </button>
              ) : (
                <span />
              )}

              {nextPage ? (
                <button
                  type="button"
                  onClick={() => selectSubPage(nextPage.id)}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors"
                >
                  <span>Next: {nextPage.label}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => selectSubPage('overview')}
                  className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                  <span>Back to Sentence Facts</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
