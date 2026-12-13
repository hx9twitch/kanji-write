import { useMemo, useState } from 'react';
import { AppView, FlashcardData } from '../types/flashcard';
import {
  ALL_LEVELS,
  getFlashcardsByLevel,
  getLevelLabel,
} from '../utils/datasetBuilder';

interface SentenceGapsScreenProps {
  headerLeft: React.ReactNode;
  onNavigate: (view: AppView) => void;
}

type GapMode = 'no_real' | 'under_target';
type CategoryGroup = 'all' | 'wk' | 'bunpro';

interface GapCardItem {
  card: FlashcardData;
  categoryLabel: string;
  categoryKey: number | string;
  isBunpro: boolean;
  tatoebaCount: number;
  nadeshikoCount: number;
  immersionKitCount: number;
  aiCount: number;
  nonAiCount: number;
  sampleVocabs: string[];
}

export function SentenceGapsScreen({ headerLeft, onNavigate }: SentenceGapsScreenProps) {
  const [gapMode, setGapMode] = useState<GapMode>('no_real');
  const [categoryGroup, setCategoryGroup] = useState<CategoryGroup>('all');
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const { allItems, orderedLevels } = useMemo(() => {
    const wkLevels = ALL_LEVELS.filter((l): l is number => typeof l === 'number').sort(
      (a, b) => a - b
    );
    const bpLevels = ALL_LEVELS.filter((l): l is string => typeof l === 'string');
    const ordered = [...wkLevels, ...bpLevels];

    const items: GapCardItem[] = [];
    for (const lvl of ordered) {
      const categoryLabel = getLevelLabel(lvl);
      const isBunpro = typeof lvl === 'string';
      for (const card of getFlashcardsByLevel(lvl)) {
        let tatoebaCount = 0;
        let nadeshikoCount = 0;
        let immersionKitCount = 0;
        let aiCount = 0;
        const vocabSet = new Set<string>();

        for (const s of card.sentences) {
          if (s.targetWord) vocabSet.add(s.targetWord);
          if (s.attribution === 'Tatoeba') tatoebaCount++;
          else if (s.attribution === 'Nadeshiko') nadeshikoCount++;
          else if (s.attribution === 'ImmersionKit') immersionKitCount++;
          else aiCount++;
        }

        const nonAiCount = tatoebaCount + nadeshikoCount + immersionKitCount;
        items.push({
          card,
          categoryLabel,
          categoryKey: lvl,
          isBunpro,
          tatoebaCount,
          nadeshikoCount,
          immersionKitCount,
          aiCount,
          nonAiCount,
          sampleVocabs: Array.from(vocabSet),
        });
      }
    }

    return { allItems: items, orderedLevels: ordered };
  }, []);

  const stats = useMemo(() => {
    let noRealTotal = 0;
    let noRealWk = 0;
    let noRealBp = 0;
    let underTargetWk30 = 0;

    for (const item of allItems) {
      if (item.nonAiCount === 0) {
        noRealTotal++;
        if (item.isBunpro) noRealBp++;
        else noRealWk++;
      }
      if (
        !item.isBunpro &&
        typeof item.categoryKey === 'number' &&
        item.categoryKey <= 30 &&
        (item.tatoebaCount < 5 || item.nadeshikoCount < 5 || item.immersionKitCount < 5)
      ) {
        underTargetWk30++;
      }
    }

    return {
      totalCards: allItems.length,
      noRealTotal,
      noRealWk,
      noRealBp,
      underTargetWk30,
    };
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return allItems.filter((item) => {
      if (gapMode === 'no_real') {
        if (item.nonAiCount > 0) return false;
      } else {
        if (
          item.tatoebaCount >= 5 &&
          item.nadeshikoCount >= 5 &&
          item.immersionKitCount >= 5
        ) {
          return false;
        }
      }

      if (categoryGroup === 'wk' && item.isBunpro) return false;
      if (categoryGroup === 'bunpro' && !item.isBunpro) return false;
      if (selectedLevelFilter !== 'all' && String(item.categoryKey) !== selectedLevelFilter) {
        return false;
      }

      if (q) {
        const hay = [
          item.card.id,
          item.card.displayTerm,
          item.card.displayReading,
          item.categoryLabel,
          ...item.sampleVocabs,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [allItems, gapMode, categoryGroup, selectedLevelFilter, searchQuery]);

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, { label: string; count: number; isBunpro: boolean }>();
    for (const item of filteredItems) {
      const key = String(item.categoryKey);
      const existing = counts.get(key);
      if (existing) {
        existing.count++;
      } else {
        counts.set(key, {
          label: item.categoryLabel,
          count: 1,
          isBunpro: item.isBunpro,
        });
      }
    }
    return Array.from(counts.entries());
  }, [filteredItems]);

  const availableLevelsForSelect = useMemo(
    () =>
      orderedLevels.filter((lvl) => {
        if (categoryGroup === 'wk') return typeof lvl === 'number';
        if (categoryGroup === 'bunpro') return typeof lvl === 'string';
        return true;
      }),
    [orderedLevels, categoryGroup]
  );

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Heading Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('learning_select')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Learning Select
            </button>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Review Mode
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 lg:p-10">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
                  Sentence Coverage Gaps
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  Items currently relying on fallback sentences or missing target counts across
                  Tatoeba, Nadeshiko, and ImmersionKit.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
                <span>
                  {stats.noRealTotal} / {stats.totalCards} no real sentences
                </span>
                <span aria-hidden="true">·</span>
                <span>WK {stats.noRealWk}</span>
                <span aria-hidden="true">·</span>
                <span>Bunpro {stats.noRealBp}</span>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setGapMode('no_real')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      gapMode === 'no_real'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    No Non-AI ({stats.noRealTotal})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGapMode('under_target')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      gapMode === 'under_target'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Under 5 per Source
                  </button>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryGroup('all');
                      setSelectedLevelFilter('all');
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      categoryGroup === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryGroup('wk');
                      setSelectedLevelFilter('all');
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      categoryGroup === 'wk'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    WaniKani
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryGroup('bunpro');
                      setSelectedLevelFilter('all');
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      categoryGroup === 'bunpro'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Bunpro
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <select
                  aria-label="Filter by category level"
                  value={selectedLevelFilter}
                  onChange={(e) => setSelectedLevelFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
                >
                  <option value="all">All levels ({filteredItems.length})</option>
                  {availableLevelsForSelect.map((lvl) => (
                    <option key={String(lvl)} value={String(lvl)}>
                      {getLevelLabel(lvl)}
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  aria-label="Search gap items"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search kanji, reading, word..."
                  className="flex-1 sm:w-56 px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {/* Category Quick Summary */}
            {categoryBreakdown.length > 0 && selectedLevelFilter === 'all' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 border-b border-slate-100 pb-4">
                <span className="font-medium text-slate-500">By category:</span>
                {categoryBreakdown.map(([key, info]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedLevelFilter(key)}
                    className="font-mono tabular-nums text-slate-600 hover:text-slate-900 hover:underline underline-offset-2 transition-colors"
                  >
                    {info.label} ({info.count})
                  </button>
                ))}
              </div>
            )}

            {/* Items Table */}
            {filteredItems.length === 0 ? (
              <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
                <p className="text-sm font-medium text-slate-700">
                  No gap items match the current filter.
                </p>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="grid grid-cols-[110px_minmax(150px,1.2fr)_minmax(140px,1fr)_minmax(180px,1fr)] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <span>Category</span>
                  <span>Item &amp; Reading</span>
                  <span>Target Vocabulary</span>
                  <span className="text-right">Sentences by Source</span>
                </div>

                <div className="divide-y divide-slate-100">
                  {filteredItems.map((item) => (
                    <div
                      key={`${item.categoryKey}-${item.card.id}`}
                      className="grid grid-cols-[110px_minmax(150px,1.2fr)_minmax(140px,1fr)_minmax(180px,1fr)] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                    >
                      <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
                        {item.categoryLabel}
                      </span>

                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="font-medium text-slate-900 truncate">
                          {item.card.displayTerm}
                        </span>
                        <span className="text-xs text-slate-500 shrink-0">
                          {item.card.displayReading}
                        </span>
                        {item.card.isIrregular && (
                          <span className="text-[11px] text-slate-400 shrink-0">· irreg.</span>
                        )}
                      </div>

                      <span className="text-xs text-slate-600 truncate">
                        {item.sampleVocabs.slice(0, 3).join(' · ') || '—'}
                      </span>

                      <div className="text-right text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {item.nonAiCount === 0 ? (
                          <span className="text-amber-700">0 real · AI fallback</span>
                        ) : (
                          <span>
                            T {item.tatoebaCount} · N {item.nadeshikoCount} · IK{' '}
                            {item.immersionKitCount}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
